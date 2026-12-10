package cn.toside.music.mobile.media;

import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;

import java.io.File;
import java.io.FileInputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * 车机兼容播放内核：原生 android.media.MediaPlayer。
 *
 * 背景：GKUI Android 5.1 上 media3/ExoPlayer 对本地 U 盘文件的所有数据源形式
 * （裸路径、file://、MediaStore content://、自建 ContentProvider、回环 HTTP）
 * 均卡在 STATE_BUFFERING，而在线播放完全正常，系统自带播放器也能播 U 盘。
 * APlayer 1.x（该设备上实测可播 U 盘）用的正是原生 MediaPlayer。
 *
 * 这里不改动主播放器：只在「本地音乐」页、低版本设备上使用，由 JS 侧
 * 显示一个简易播放条。setDataSource 依次尝试三种在车机上可行性递增的方式，
 * 并把每一步结果记录下来供「本地播放诊断」查看：
 *   1) FileInputStream 的 FD（扫描阶段已证明该方式能读 U 盘）
 *   2) 裸绝对路径（交给系统 mediaserver 按路径打开）
 *   3) 本 App 自建 ContentProvider 的 content:// URI
 */
public class NativeAudioModule extends ReactContextBaseJavaModule {

  public static final String NAME = "NativeAudioModule";

  private final ReactApplicationContext ctx;
  private final Handler handler = new Handler(Looper.getMainLooper());
  private final List<String> queue = new ArrayList<>();

  private MediaPlayer player;
  private FileInputStream stream;
  private int index = -1;
  private boolean playing = false;
  private boolean shuffle = false;
  private volatile boolean lastPlayOk = true;
  private volatile String log = "尚未开始播放";
  private Runnable progressTask;

  public NativeAudioModule(ReactApplicationContext reactContext) {
    super(reactContext);
    ctx = reactContext;
  }

  @NonNull
  @Override
  public String getName() {
    return NAME;
  }

  private void emit(String event, WritableMap params) {
    try {
      if (ctx.hasActiveReactInstance()) {
        ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class).emit(event, params);
      }
    } catch (Exception ignored) {
      // JS 侧尚未订阅时忽略
    }
  }

  private void emitState(String error) {
    WritableMap p = Arguments.createMap();
    p.putInt("index", index);
    p.putBoolean("isPlaying", playing);
    int position = 0;
    int duration = 0;
    if (player != null) {
      try {
        position = player.getCurrentPosition();
        duration = player.getDuration();
      } catch (Exception ignored) {
        // 未 prepare 完成时取不到，忽略
      }
    }
    p.putInt("position", position);
    p.putInt("duration", duration);
    p.putString("error", error == null ? "" : error);
    emit("onNativeAudioState", p);
  }

  private void stopProgress() {
    if (progressTask != null) {
      handler.removeCallbacks(progressTask);
      progressTask = null;
    }
  }

  private void startProgress() {
    stopProgress();
    progressTask = new Runnable() {
      @Override
      public void run() {
        if (player == null || !playing) return;
        try {
          WritableMap p = Arguments.createMap();
          p.putInt("position", player.getCurrentPosition());
          p.putInt("duration", player.getDuration());
          emit("onNativeAudioProgress", p);
        } catch (Exception ignored) {
          return;
        }
        handler.postDelayed(this, 500);
      }
    };
    handler.postDelayed(progressTask, 500);
  }

  private void closeStream() {
    if (stream != null) {
      try {
        stream.close();
      } catch (Exception ignored) {
      }
      stream = null;
    }
  }

  private void releasePlayer() {
    stopProgress();
    if (player != null) {
      try {
        player.reset();
      } catch (Exception ignored) {
      }
      try {
        player.release();
      } catch (Exception ignored) {
      }
      player = null;
    }
    closeStream();
    playing = false;
  }

  /** 依次尝试三种数据源；每次都用全新 MediaPlayer，避免失败后状态非法 */
  private MediaPlayer createPlayer(String path, StringBuilder sb) {
    // 1) FileInputStream 的 FileDescriptor —— 扫描已证明能顺序读 U 盘
    FileInputStream fis = null;
    try {
      fis = new FileInputStream(path);
      long length = new File(path).length();
      MediaPlayer mp = new MediaPlayer();
      mp.setDataSource(fis.getFD(), 0, length);
      stream = fis;
      sb.append("FD:ok(len=").append(length).append("); ");
      return mp;
    } catch (Exception err) {
      sb.append("FD:fail(").append(err.getClass().getSimpleName()).append(": ")
          .append(err.getMessage()).append("); ");
      if (fis != null) {
        try {
          fis.close();
        } catch (Exception ignored) {
        }
      }
    }

    // 2) 裸路径，由系统 mediaserver 按路径打开
    MediaPlayer byPath = new MediaPlayer();
    try {
      byPath.setDataSource(path);
      sb.append("path:ok; ");
      return byPath;
    } catch (Exception err) {
      sb.append("path:fail(").append(err.getClass().getSimpleName()).append("); ");
      try {
        byPath.release();
      } catch (Exception ignored) {
      }
    }

    // 3) 本 App 自建 provider 的 content:// URI
    MediaPlayer byUri = new MediaPlayer();
    try {
      String uri = new Uri.Builder()
          .scheme("content")
          .authority(ctx.getPackageName() + ".localaudio")
          .appendPath("audio")
          .appendQueryParameter("p", path)
          .build()
          .toString();
      byUri.setDataSource(ctx, Uri.parse(uri));
      sb.append("content:ok; ");
      return byUri;
    } catch (Exception err) {
      sb.append("content:fail(").append(err.getClass().getSimpleName()).append("); ");
      try {
        byUri.release();
      } catch (Exception ignored) {
      }
    }
    return null;
  }

  /** 下一首索引：随机模式随机取（不重复当前），顺序模式按列表递增 */
  private int getNextIndex() {
    final int size = queue.size();
    if (size < 2) return index < 0 ? 0 : index;
    if (shuffle) return (index + 1 + new java.util.Random().nextInt(size - 1)) % size;
    return index + 1;
  }

  private void playIndex(int target) {
    if (queue.isEmpty()) return;
    final int size = queue.size();
    // 本地列表循环播放：播到末尾回到第一首，往前越过开头回到最后一首。
    // 连续失败由 JS 会话计数控制（达到 3 首会 stop），这里只管正常切歌。
    if (target < 0 || target >= size) {
      target = ((target % size) + size) % size;
    }
    releasePlayer();
    index = target;
    String path = queue.get(target);
    StringBuilder sb = new StringBuilder();
    sb.append("API").append(Build.VERSION.SDK_INT).append(" | ").append(path).append(" | ");

    MediaPlayer mp = createPlayer(path, sb);
    if (mp == null) {
      lastPlayOk = false;
      log = sb.append("=> 全部数据源失败").toString();
      emitState("setDataSource 全部失败");
      return;
    }
    lastPlayOk = true;
    player = mp;
    try {
      mp.setAudioStreamType(AudioManager.STREAM_MUSIC);
      mp.setOnPreparedListener(p -> {
        try {
          p.start();
          playing = true;
          log = sb.append("prepared; started; duration=").append(p.getDuration()).toString();
          emitState(null);
          startProgress();
        } catch (Exception err) {
          playing = false;
          log = sb.append("start:fail(").append(err.getMessage()).append(")").toString();
          emitState("start 失败: " + err.getMessage());
        }
      });
      mp.setOnCompletionListener(p -> {
        log = sb.append("completed; ").toString();
        // 不在 MediaPlayer 的回调线程里直接 release 自身
        handler.post(() -> playIndex(getNextIndex()));
      });
      mp.setOnErrorListener((p, what, extra) -> {
        playing = false;
        log = sb.append("error(what=").append(what).append(", extra=").append(extra).append(")").toString();
        emitState("MediaPlayer 错误 " + what + "/" + extra);
        return true;
      });
      mp.prepareAsync();
      sb.append("prepareAsync; ");
      log = sb.toString();
      emitState(null);
    } catch (Exception err) {
      playing = false;
      log = sb.append("prepare:fail(").append(err.getMessage()).append(")").toString();
      emitState("prepare 失败: " + err.getMessage());
    }
  }

  @ReactMethod
  public void play(ReadableArray paths, int startIndex, boolean shuffleMode, Promise promise) {
    shuffle = shuffleMode;
    queue.clear();
    for (int i = 0; i < paths.size(); i++) {
      String p = paths.getString(i);
      if (p != null && !p.isEmpty()) queue.add(p);
    }
    if (queue.isEmpty()) {
      promise.reject("-1", "empty queue");
      return;
    }
    // false 表示文件确实打不开（U 盘拔出 / 文件删除），JS 会回退到原播放器
    // 让它继续联网找歌，保证「本地播放」和「联网查找」两条路并存。
    playIndex(Math.max(0, Math.min(startIndex, queue.size() - 1)));
    promise.resolve(lastPlayOk);
  }

  /** 列表里删了几首之后替换队列，只更新数据不重启播放 */
  @ReactMethod
  public void updateQueue(ReadableArray paths, int currentIndex, Promise promise) {
    List<String> next = new ArrayList<>();
    for (int i = 0; i < paths.size(); i++) {
      String p = paths.getString(i);
      if (p != null && !p.isEmpty()) next.add(p);
    }
    queue.clear();
    queue.addAll(next);
    if (currentIndex >= 0 && currentIndex < queue.size()) index = currentIndex;
    promise.resolve(true);
  }

  @ReactMethod
  public void toggle(Promise promise) {
    if (player == null) {
      promise.resolve(false);
      return;
    }
    try {
      if (playing) {
        player.pause();
        playing = false;
        stopProgress();
      } else {
        player.start();
        playing = true;
        startProgress();
      }
      emitState(null);
      promise.resolve(playing);
    } catch (Exception err) {
      promise.reject("-1", err.toString());
    }
  }

  @ReactMethod
  public void next(Promise promise) {
    playIndex(getNextIndex());
    promise.resolve(true);
  }

  @ReactMethod
  public void prev(Promise promise) {
    playIndex(index - 1 < 0 ? 0 : index - 1);
    promise.resolve(true);
  }

  @ReactMethod
  public void seek(double millis, Promise promise) {
    if (player == null) {
      promise.resolve(false);
      return;
    }
    try {
      player.seekTo((int) millis);
      emitState(null);
      promise.resolve(true);
    } catch (Exception err) {
      promise.reject("-1", err.toString());
    }
  }

  @ReactMethod
  public void stop(Promise promise) {
    releasePlayer();
    index = -1;
    emitState(null);
    promise.resolve(true);
  }

  @ReactMethod
  public void getLog(Promise promise) {
    promise.resolve(log);
  }

  @ReactMethod
  public void addListener(String eventName) {
    // RN NativeEventEmitter 要求
  }

  @ReactMethod
  public void removeListeners(Integer count) {
    // RN NativeEventEmitter 要求
  }

  public void onCatalystInstanceDestroy() {
    releasePlayer();
  }
}
