package cn.toside.music.mobile.media;

import android.content.ContentResolver;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;

import androidx.annotation.NonNull;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;

/**
 * 自定义主题图片预处理：在原生侧把用户选中的大图一次性降采样到当前屏幕分辨率，
 * 并另存一张正方形缩略图供主题设置页使用。
 *
 * 设计要点（针对 GKUI 等 Android 5.x 低配车机）：
 *  - 原图永远不进 JS 内存：不走 readFile(path, 'base64')，只在原生侧短暂复制后删除；
 *  - 运行时只加载降采样后的小图（屏幕尺寸 JPEG）和 96px 缩略图；
 *  - 解码统一用 decodeFileDescriptor（不依赖 decodeStream 对 InputStream 的 mark 支持），
 *    并给 RGB_565 失败准备 ARGB_8888 回退；
 *  - createScaledBitmap/createBitmap 在尺寸未变化时可能返回原对象，回收前必须判同一性。
 *
 * 主题元数据只保存这两个文件名，且整体不写入设置备份：不同设备分辨率不同，
 * 压缩后的图片迁移过去既不清晰也白白占空间。
 */
public class ThemeImageModule extends ReactContextBaseJavaModule {

  public static final String NAME = "ThemeImageModule";

  /** 拒绝像素量过大的原图，避免解码瞬间 OOM */
  private static final long MAX_SOURCE_PIXELS = 40_000_000L;
  private static final int THUMB_SIZE = 96;
  private static final int JPEG_QUALITY = 82;
  private static final int THUMB_QUALITY = 75;

  private final ReactApplicationContext ctx;

  public ThemeImageModule(ReactApplicationContext reactContext) {
    super(reactContext);
    ctx = reactContext;
  }

  @NonNull
  @Override
  public String getName() {
    return NAME;
  }

  private InputStream open(String src) throws Exception {
    if (src == null || src.isEmpty()) throw new IllegalArgumentException("empty path");
    if (src.startsWith("content://")) {
      ContentResolver resolver = ctx.getContentResolver();
      InputStream is = resolver.openInputStream(Uri.parse(src));
      if (is == null) throw new IllegalArgumentException("cannot open uri");
      return is;
    }
    String path = src.startsWith("file://") ? Uri.parse(src).getPath() : src;
    return new FileInputStream(path);
  }

  /** 顺序流复制到缓存临时文件，之后统一按文件路径/FD 解码，避开老 ROM 的流兼容问题 */
  private File copyToTemp(String src) throws Exception {
    File dir = new File(ctx.getCacheDir(), "theme_image_tmp");
    if (!dir.exists() && !dir.mkdirs()) throw new IOException("mkdir temp failed");
    File tmp = new File(dir, UUID.randomUUID().toString().replace("-", "") + ".src");
    try (InputStream in = open(src); OutputStream out = new FileOutputStream(tmp)) {
      byte[] buf = new byte[64 * 1024];
      int n;
      while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }
    if (tmp.length() <= 0) {
      tmp.delete();
      throw new IOException("empty source");
    }
    return tmp;
  }

  private static int[] readBounds(File file) throws Exception {
    BitmapFactory.Options bounds = new BitmapFactory.Options();
    bounds.inJustDecodeBounds = true;
    try (FileInputStream fis = new FileInputStream(file)) {
      BitmapFactory.decodeFileDescriptor(fis.getFD(), null, bounds);
    }
    return new int[]{bounds.outWidth, bounds.outHeight};
  }

  private static Bitmap decodeSampled(File file, int sample) throws Exception {
    BitmapFactory.Options opts = new BitmapFactory.Options();
    opts.inSampleSize = sample;
    opts.inPreferredConfig = Bitmap.Config.RGB_565;
    try (FileInputStream fis = new FileInputStream(file)) {
      Bitmap bmp = BitmapFactory.decodeFileDescriptor(fis.getFD(), null, opts);
      if (bmp != null) return bmp;
    }
    // 部分车机 ROM 的 RGB_565 解码会返回 null，退回默认配置再解一次
    BitmapFactory.Options fallback = new BitmapFactory.Options();
    fallback.inSampleSize = sample;
    try (FileInputStream fis = new FileInputStream(file)) {
      return BitmapFactory.decodeFileDescriptor(fis.getFD(), null, fallback);
    }
  }

  /** 官方推荐的两段式采样：解码结果保证不小于请求尺寸 */
  private static int computeInSampleSize(int w, int h, int reqW, int reqH) {
    int sample = 1;
    if (h > reqH || w > reqW) {
      int halfH = h / 2;
      int halfW = w / 2;
      while ((halfH / sample) >= reqH && (halfW / sample) >= reqW) sample *= 2;
    }
    return sample;
  }

  private static void writeJpeg(Bitmap bitmap, File file, int quality) throws Exception {
    try (OutputStream os = new FileOutputStream(file)) {
      if (!bitmap.compress(Bitmap.CompressFormat.JPEG, quality, os)) {
        throw new IllegalStateException("compress failed");
      }
    }
  }

  private static String message(Exception err) {
    return err.getMessage() == null ? "process failed" : err.getMessage();
  }

  @ReactMethod
  public void resizeThemeImage(String src, String dir, double maxWidth, double maxHeight, Promise promise) {
    Bitmap decoded = null;
    Bitmap scaled = null;
    Bitmap cropped = null;
    Bitmap square = null;
    Bitmap thumb = null;
    File source = null;
    try {
      int maxW = Math.max(320, (int) maxWidth);
      int maxH = Math.max(320, (int) maxHeight);

      // 1) 把所选图片落到缓存临时文件（原生侧顺序复制，处理完删除）
      try {
        source = copyToTemp(src);
      } catch (Exception err) {
        promise.reject("IMAGE_OPEN_FAILED", message(err));
        return;
      }

      // 2) 只读尺寸，不分配像素内存
      int srcW;
      int srcH;
      try {
        int[] size = readBounds(source);
        srcW = size[0];
        srcH = size[1];
      } catch (Exception err) {
        promise.reject("IMAGE_DECODE_FAILED", message(err));
        return;
      }
      if (srcW <= 0 || srcH <= 0) {
        promise.reject("IMAGE_DECODE_FAILED", "cannot decode bounds");
        return;
      }
      if ((long) srcW * srcH > MAX_SOURCE_PIXELS) {
        promise.reject("IMAGE_TOO_LARGE", "source pixels too large");
        return;
      }

      // 3) 按 2 的幂降采样解码
      try {
        decoded = decodeSampled(source, computeInSampleSize(srcW, srcH, maxW, maxH));
      } catch (Exception err) {
        promise.reject("IMAGE_DECODE_FAILED", message(err));
        return;
      }
      if (decoded == null) {
        promise.reject("IMAGE_DECODE_FAILED", "decode failed");
        return;
      }

      // 4) cover 缩放到能覆盖屏幕（不放大），再居中裁剪到屏幕尺寸
      float scale = Math.max((float) maxW / decoded.getWidth(), (float) maxH / decoded.getHeight());
      scale = Math.min(scale, 1f);
      int targetW = Math.max(1, Math.round(decoded.getWidth() * scale));
      int targetH = Math.max(1, Math.round(decoded.getHeight() * scale));
      scaled = Bitmap.createScaledBitmap(decoded, targetW, targetH, true);
      // 目标尺寸没变时 createScaledBitmap 会直接返回原 bitmap，不能盲目回收
      if (scaled != decoded) decoded.recycle();
      decoded = null;

      int cropW = Math.min(targetW, maxW);
      int cropH = Math.min(targetH, maxH);
      int left = (targetW - cropW) / 2;
      int top = (targetH - cropH) / 2;
      cropped = Bitmap.createBitmap(scaled, left, top, cropW, cropH);
      if (cropped != scaled) scaled.recycle();
      scaled = null;

      // 5) 主题设置页用的小缩略图，避免卡片去解码背景图
      int side = Math.min(cropW, cropH);
      square = Bitmap.createBitmap(cropped, (cropW - side) / 2, (cropH - side) / 2, side, side);
      thumb = Bitmap.createScaledBitmap(square, THUMB_SIZE, THUMB_SIZE, true);
      if (square != cropped) square.recycle();
      square = null;

      // 6) 只把两张小图落到应用私有目录
      File outDir = new File(dir);
      if (!outDir.exists() && !outDir.mkdirs()) {
        promise.reject("IMAGE_WRITE_FAILED", "mkdir failed");
        return;
      }
      String id = UUID.randomUUID().toString().replace("-", "");
      String bgName = id + ".jpg";
      String thumbName = id + "_thumb.jpg";
      File bgFile = new File(outDir, bgName);
      File thumbFile = new File(outDir, thumbName);
      try {
        writeJpeg(cropped, bgFile, JPEG_QUALITY);
        writeJpeg(thumb, thumbFile, THUMB_QUALITY);
      } catch (Exception err) {
        bgFile.delete();
        thumbFile.delete();
        promise.reject("IMAGE_WRITE_FAILED", message(err));
        return;
      }

      WritableMap result = Arguments.createMap();
      result.putString("bg", bgName);
      result.putString("thumb", thumbName);
      promise.resolve(result);
    } catch (OutOfMemoryError err) {
      promise.reject("IMAGE_TOO_LARGE", "out of memory");
    } catch (Exception err) {
      promise.reject("INVALID_IMAGE", message(err));
    } finally {
      if (decoded != null) decoded.recycle();
      if (scaled != null) scaled.recycle();
      if (cropped != null) cropped.recycle();
      if (square != null) square.recycle();
      if (thumb != null) thumb.recycle();
      if (source != null) source.delete();
    }
  }
}
