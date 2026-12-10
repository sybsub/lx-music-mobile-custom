package cn.toside.music.mobile.media;

import android.content.ContentResolver;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.os.Build;
import android.util.Log;

import androidx.annotation.NonNull;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * App 内的本地音频流服务（仅绑定 127.0.0.1）。
 *
 * 用途：GKUI 等 Android 5.1 车机上，media3 的 FileDataSource / ContentDataSource
 * 读 USB OTG 挂载会一直卡在「缓冲中」，但在线流（DefaultHttpDataSource）完全正常，
 * 且扫描本地音乐时已证明 FileInputStream 顺序读 U 盘文件是可行的。
 * 因此这里用「顺序读 U 盘文件 + 回环 HTTP 流」把本地音频交给播放器，
 * 只依赖这两个在车机上已验证可用的能力：
 *  - 不写车机内部闪存（零复制、零缓存）
 *  - 不依赖 MediaStore / MediaProvider / DocumentsUI / FileProvider
 *  - 不依赖 App 进程对 U 盘做随机 seek
 *
 * 播放器侧的关键点：react-native-track-player 的 Utils.isLocal() 把
 * file://、content:// 以及 host 为 127.0.0.1 / localhost 的 URL 全部判为
 * 「本地」，走 DefaultDataSource.Factory 分支；而在线播放走的是另一条
 * DefaultHttpDataSource.Factory + enableCaching 分支。车机上只有后者被验证可用。
 * 因此这里绑定 127.0.0.2（同样是本机回环，但不在 isLocal 白名单里），
 * 让本地音频走与在线播放完全相同的数据源分支。
 */
public class LocalStreamModule extends ReactContextBaseJavaModule {

  public static final String NAME = "LocalStreamModule";
  private static final String TAG = "LxmLocalStream";

  private final Map<String, String> routes = new ConcurrentHashMap<>();
  private ServerSocket serverSocket;
  private volatile int port = -1;
  private volatile String boundHost = "127.0.0.2";

  public LocalStreamModule(ReactApplicationContext reactContext) {
    super(reactContext);
    startServer();
  }

  @NonNull
  @Override
  public String getName() {
    return NAME;
  }

  private void startServer() {
    // 优先 127.0.0.2：同样是回环，但不会被 Utils.isLocal() 判成本地文件。
    // 若系统不允许绑定该地址，回退到 127.0.0.1（仍可用，只是走另一条数据源分支）。
    for (String host : new String[]{"127.0.0.2", "127.0.0.1"}) {
      try {
        serverSocket = new ServerSocket(0, 8, InetAddress.getByName(host));
        boundHost = host;
        port = serverSocket.getLocalPort();
        Thread acceptThread = new Thread(this::acceptLoop, "lxm-local-stream");
        acceptThread.setDaemon(true);
        acceptThread.start();
        Log.i(TAG, "local stream server started on " + host + ":" + port);
        return;
      } catch (Exception err) {
        Log.w(TAG, "bind " + host + " failed: " + err.getMessage());
      }
    }
    port = -1;
  }

  /** 把一个本地文件注册成回环 HTTP URL */
  @ReactMethod
  public void getStreamUrl(String path, Promise promise) {
    if (port < 0 || serverSocket == null || serverSocket.isClosed()) {
      promise.reject("-1", "local stream server unavailable");
      return;
    }
    if (path == null || !path.startsWith("/")) {
      promise.reject("-1", "invalid file path");
      return;
    }
    // 用顺序流试开一次来确认文件真的可读：车机上 stat/exists 对 U 盘会误报，
    // 而扫描歌曲时已证明 FileInputStream 是可靠的。打不开就返回失败，
    // 让 JS 侧走「文件丢失 → 联网找歌」的兜底。
    try (FileInputStream probe = new FileInputStream(path)) {
      // open succeeded
    } catch (Exception err) {
      promise.reject("-1", "file not readable");
      return;
    }
    String token = Integer.toHexString(path.hashCode()) + "_" + path.length();
    routes.put(token, path);
    promise.resolve("http://" + boundHost + ":" + port + "/" + token);
  }

  /** 用本 App 的 LocalAudioProvider 生成 content:// URI（与手机成功案例同一分支） */
  @ReactMethod
  public void getContentUri(String path, Promise promise) {
    if (path == null || !path.startsWith("/")) {
      promise.reject("-1", "invalid file path");
      return;
    }
    File file = new File(path);
    if (!file.isFile()) {
      promise.reject("-1", "file not found");
      return;
    }
    String uri = new Uri.Builder()
        .scheme(ContentResolver.SCHEME_CONTENT)
        .authority(getReactApplicationContext().getPackageName() + ".localaudio")
        .appendPath("audio")
        .appendQueryParameter("p", path)
        .build()
        .toString();
    promise.resolve(uri);
  }

  /** 诊断用：验证 ContentResolver 能否真的拿到该 content:// 的文件描述符 */
  @ReactMethod
  public void probeContentUri(String uriString, Promise promise) {
    android.content.ContentResolver resolver = getReactApplicationContext().getContentResolver();
    Uri uri = Uri.parse(uriString);
    try {
      AssetFileDescriptor afd = resolver.openAssetFileDescriptor(uri, "r");
      if (afd == null) throw new java.io.FileNotFoundException("no asset file descriptor");
      long length = afd.getLength();
      // 关键：不只是「能拿到 AFD」，而是真的从 FD 流里读一次。
      // media3 的 ContentDataSource 正是这么读的；拿得到 FD 却读不出字节
      // 会表现为一直「缓冲中」且不报 PlaybackError。
      int read;
      try (java.io.InputStream in = afd.createInputStream()) {
        byte[] buffer = new byte[16];
        read = in.read(buffer);
      }
      afd.close();
      promise.resolve(read >= 0 ? (double) length : -1d);
    } catch (Exception primary) {
      // 部分 DocumentsProvider 只实现 openDocument，不支持 openAssetFileDescriptor。
      // 退一步用 openInputStream 再验一次，避免把「本来能播的歌」误判成已失效。
      try (java.io.InputStream in = resolver.openInputStream(uri)) {
        if (in == null) throw new java.io.FileNotFoundException("no input stream");
        byte[] buffer = new byte[16];
        int read = in.read(buffer);
        promise.resolve(read >= 0 ? 1d : -1d);
      } catch (Exception secondary) {
        promise.reject("-1", primary.toString() + " / " + secondary.toString());
      }
    }
  }

  /** 一键诊断：把设备侧的真实状态返回给 JS 展示，避免继续靠猜 */
  @ReactMethod
  public void getDiagnostics(String path, Promise promise) {
    WritableMap map = Arguments.createMap();
    map.putInt("sdk", Build.VERSION.SDK_INT);
    map.putString("host", boundHost);
    map.putInt("port", port);
    map.putBoolean("serverAlive", serverSocket != null && !serverSocket.isClosed());
    map.putBoolean("moduleLoaded", true);

    File file = new File(path);
    map.putBoolean("isFile", file.isFile());
    map.putDouble("length", (double) file.length());
    long begin = System.currentTimeMillis();
    try (FileInputStream in = new FileInputStream(path)) {
      byte[] buffer = new byte[16];
      int read = in.read(buffer);
      map.putBoolean("canOpen", true);
      map.putInt("readBytes", Math.max(read, 0));
      map.putDouble("readMs", (double) (System.currentTimeMillis() - begin));
    } catch (Exception err) {
      map.putBoolean("canOpen", false);
      map.putString("openError", err.toString());
    }
    promise.resolve(map);
  }

  private void acceptLoop() {
    while (serverSocket != null && !serverSocket.isClosed()) {
      try {
        final Socket socket = serverSocket.accept();
        Thread worker = new Thread(() -> handleConnection(socket), "lxm-stream-conn");
        worker.setDaemon(true);
        worker.start();
      } catch (Exception err) {
        if (serverSocket == null || serverSocket.isClosed()) break;
        Log.w(TAG, "accept failed: " + err.getMessage());
      }
    }
  }

  private void handleConnection(Socket socket) {
    try (Socket conn = socket) {
      conn.setSoTimeout(20000);
      BufferedReader reader = new BufferedReader(
          new InputStreamReader(conn.getInputStream(), StandardCharsets.ISO_8859_1));
      String requestLine = reader.readLine();
      if (requestLine == null) return;

      String[] parts = requestLine.split(" ");
      if (parts.length < 2) return;
      String method = parts[0].toUpperCase(Locale.US);
      String target = parts[1];

      String rangeHeader = null;
      String header;
      while ((header = reader.readLine()) != null && !header.isEmpty()) {
        if (header.toLowerCase(Locale.US).startsWith("range:")) {
          rangeHeader = header.substring(6).trim();
        }
      }

      String token = target.substring(1).split("\\?")[0];
      String filePath = routes.get(token);
      if (filePath == null) {
        writeResponse(conn, "404 Not Found", null, null, 0, 0, "text/plain", method);
        return;
      }

      File file = new File(filePath);
      long length = file.length();

      // 拿不到长度时改用 close-delimited 响应（不写 Content-Length，写完关连接）
      if (length <= 0) {
        writeUnboundedResponse(conn, file, mimeOf(filePath), method);
        return;
      }

      long start = 0;
      long end = length - 1;
      boolean partial = false;
      if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
        String spec = rangeHeader.substring(6);
        int dash = spec.indexOf('-');
        if (dash >= 0) {
          try {
            String from = spec.substring(0, dash).trim();
            String to = spec.substring(dash + 1).trim();
            if (!from.isEmpty()) {
              start = Long.parseLong(from);
              partial = true;
            }
            if (!to.isEmpty()) end = Math.min(Long.parseLong(to), length - 1);
          } catch (NumberFormatException ignored) {
            start = 0;
            end = length - 1;
            partial = false;
          }
        }
      }
      if (start < 0 || start >= length) start = 0;
      if (end < start) end = length - 1;

      String status = partial ? "206 Partial Content" : "200 OK";
      String contentRange = partial
          ? "Content-Range: bytes " + start + "-" + end + "/" + length + "\r\n"
          : null;
      writeResponse(conn, status, file, contentRange, start, end - start + 1, mimeOf(filePath), method);
    } catch (Exception err) {
      Log.w(TAG, "connection error: " + err.getMessage());
    }
  }

  private void writeResponse(Socket conn, String status, File file, String contentRange,
                             long start, long contentLength, String mime, String method) throws Exception {
    StringBuilder head = new StringBuilder();
    head.append("HTTP/1.1 ").append(status).append("\r\n");
    head.append("Content-Type: ").append(mime).append("\r\n");
    head.append("Accept-Ranges: bytes\r\n");
    head.append("Content-Length: ").append(contentLength).append("\r\n");
    if (contentRange != null) head.append(contentRange);
    head.append("Connection: close\r\n\r\n");

    OutputStream out = conn.getOutputStream();
    out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
    if ("HEAD".equals(method) || file == null) {
      out.flush();
      return;
    }

    try (FileInputStream input = new FileInputStream(file)) {
      skipFully(input, start);
      streamOut(input, out, contentLength);
    }
  }

  /** 未知长度时：不写 Content-Length，靠关闭连接表示结束 */
  private void writeUnboundedResponse(Socket conn, File file, String mime, String method) throws Exception {
    String head = "HTTP/1.1 200 OK\r\n"
        + "Content-Type: " + mime + "\r\n"
        + "Connection: close\r\n\r\n";
    OutputStream out = conn.getOutputStream();
    out.write(head.getBytes(StandardCharsets.ISO_8859_1));
    if ("HEAD".equals(method)) {
      out.flush();
      return;
    }
    try (FileInputStream input = new FileInputStream(file)) {
      byte[] buffer = new byte[16384];
      int read;
      while ((read = input.read(buffer)) > 0) out.write(buffer, 0, read);
      out.flush();
    }
  }

  /** 纯顺序读跳过前 N 字节，不用 FileInputStream.skip（部分 FUSE 挂载不支持 seek） */
  private void skipFully(FileInputStream input, long bytes) throws Exception {
    if (bytes <= 0) return;
    byte[] buffer = new byte[8192];
    long left = bytes;
    while (left > 0) {
      int read = input.read(buffer, 0, (int) Math.min(buffer.length, left));
      if (read < 0) break;
      left -= read;
    }
  }

  private void streamOut(FileInputStream input, OutputStream out, long bytes) throws Exception {
    byte[] buffer = new byte[16384];
    long left = bytes;
    while (left > 0) {
      int read = input.read(buffer, 0, (int) Math.min(buffer.length, left));
      if (read < 0) break;
      out.write(buffer, 0, read);
      left -= read;
    }
    out.flush();
  }

  private String mimeOf(String path) {
    String lower = path.toLowerCase(Locale.US);
    if (lower.endsWith(".flac")) return "audio/flac";
    if (lower.endsWith(".m4a") || lower.endsWith(".mp4") || lower.endsWith(".aac")) return "audio/mp4";
    if (lower.endsWith(".ogg")) return "audio/ogg";
    if (lower.endsWith(".wav")) return "audio/x-wav";
    if (lower.endsWith(".ape")) return "audio/x-ape";
    if (lower.endsWith(".wma")) return "audio/x-ms-wma";
    return "audio/mpeg";
  }
}
