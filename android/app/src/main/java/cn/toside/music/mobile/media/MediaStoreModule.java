package cn.toside.music.mobile.media;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.provider.MediaStore;

import androidx.annotation.NonNull;

import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * 把本地音频的绝对路径换成 MediaStore 的 content:// URI。
 *
 * 参考 APlayer（同为 media3 1.8.0）在 Android 5.1 车机上播放 U 盘歌曲的做法：
 * 它从不把 /storage/... 裸路径或 file:// 交给播放器，而是用
 * content://media/external/audio/media/<id>。media3 的 DefaultDataSource 遇到
 * content:// 会走 ContentDataSource，由系统 MediaProvider 以系统权限打开文件描述符，
 * 应用进程不需要按路径 open —— GKUI 这类车机的 USB OTG 挂载恰恰会在这一步卡住。
 *
 * 在线流走 DefaultHttpDataSource 不受影响，这也解释了「在线正常、本地一直缓冲」。
 */
public class MediaStoreModule extends ReactContextBaseJavaModule {

  public static final String NAME = "MediaStoreModule";

  public MediaStoreModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @NonNull
  @Override
  public String getName() {
    return NAME;
  }

  /** 返回 content:// URI；查不到时返回 null，由 JS 侧决定降级策略 */
  @ReactMethod
  public void getAudioContentUri(final String path, final Promise promise) {
    // MediaStore 查询与扫描都是 IO，放到工作线程，避免阻塞 JS/UI
    new Thread(() -> {
      try {
        String uri = findByPath(path);
        if (uri == null) {
          // 文件还没被系统索引：主动扫描注册一次再查
          scanAndWait(path);
          uri = findByPath(path);
        }
        promise.resolve(uri);
      } catch (Exception err) {
        promise.reject("-1", err.getMessage());
      }
    }, "lxm-mediastore").start();
  }

  private String findByPath(String path) {
    ContentResolver resolver = getReactApplicationContext().getContentResolver();
    Cursor cursor = null;
    try {
      cursor = resolver.query(
          MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
          new String[]{MediaStore.Audio.Media._ID},
          MediaStore.Audio.Media.DATA + "=?",
          new String[]{path},
          null);
      if (cursor != null && cursor.moveToFirst()) {
        long id = cursor.getLong(cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID));
        return ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id).toString();
      }
    } catch (Exception ignored) {
      // 部分车机裁剪了 MediaProvider 或列名不同，交给上层兜底
    } finally {
      if (cursor != null) {
        try {
          cursor.close();
        } catch (Exception ignored) {
          // ignore
        }
      }
    }
    return null;
  }

  private void scanAndWait(String path) {
    final CountDownLatch latch = new CountDownLatch(1);
    try {
      MediaScannerConnection.scanFile(
          getReactApplicationContext(),
          new String[]{path},
          new String[]{"audio/*"},
          (scannedPath, uri) -> latch.countDown());
      // 车机上扫描服务可能不可用，必须有超时，不能把播放卡死
      latch.await(4, TimeUnit.SECONDS);
    } catch (Exception ignored) {
      // 扫描服务不可用，交给上层兜底
    }
  }
}
