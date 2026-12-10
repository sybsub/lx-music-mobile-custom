package cn.toside.music.mobile.media;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * 给本 App 的本地音频提供 content:// URI，直接返回 U 盘文件的文件描述符。
 *
 * 依据两台设备的诊断对比：
 *  - 手机（SDK 36）能播的歌曲，播放 URL 是 content://...externalstorage.documents/...，
 *    走 media3 的 ContentDataSource（系统 ContentResolver 打开 FD）；
 *  - 车机（SDK 22）没有 DocumentsUI / ExternalStorageProvider，给不出这种 URI；
 *    而回环 HTTP 虽然 fetch 自测通，播放器的 HttpURLConnection 却读不到
 *    （车机全局代理等原因）。
 * 因此由 App 自己提供 provider，让车机也走与手机成功案例相同的 content:// 分支。
 *
 * 直接对原始路径 ParcelFileDescriptor.open（不需要 seek、不复制、不写内部存储），
 * 顺序读 U 盘文件在扫描阶段已被证明可用。
 */
public class LocalAudioProvider extends ContentProvider {

  @Override
  public boolean onCreate() {
    return true;
  }

  private String resolvePath(Uri uri) throws FileNotFoundException {
    String path = uri.getQueryParameter("p");
    if (path == null || !path.startsWith("/")) throw new FileNotFoundException("invalid path");
    return path;
  }

  @Override
  public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
    String path = resolvePath(uri);
    if (!"r".equals(mode)) throw new FileNotFoundException("read only");
    File file = new File(path);
    if (!file.isFile()) throw new FileNotFoundException(path);
    return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
  }

  /** ContentDataSource 用 openAssetFileDescriptor 取长度，显式提供以免被当成未知长度 */
  @Override
  public AssetFileDescriptor openAssetFile(Uri uri, String mode) throws FileNotFoundException {
    ParcelFileDescriptor pfd = openFile(uri, mode);
    long length = new File(resolvePath(uri)).length();
    return new AssetFileDescriptor(pfd, 0,
        length > 0 ? length : AssetFileDescriptor.UNKNOWN_LENGTH);
  }

  @Override
  public String getType(Uri uri) {
    String path = uri.getQueryParameter("p");
    if (path == null) return "audio/*";
    String lower = path.toLowerCase();
    if (lower.endsWith(".flac")) return "audio/flac";
    if (lower.endsWith(".m4a") || lower.endsWith(".mp4")) return "audio/mp4";
    if (lower.endsWith(".ogg")) return "audio/ogg";
    if (lower.endsWith(".wav")) return "audio/x-wav";
    return "audio/mpeg";
  }

  @Override
  public Cursor query(Uri uri, String[] projection, String selection,
                      String[] selectionArgs, String sortOrder) {
    return null;
  }

  @Override
  public Uri insert(Uri uri, ContentValues values) {
    return null;
  }

  @Override
  public int delete(Uri uri, String selection, String[] selectionArgs) {
    return 0;
  }

  @Override
  public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
    return 0;
  }
}
