package cn.toside.music.mobile.statusbar;

import android.app.Activity;
import android.app.Application;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.annotation.NonNull;

import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.UiThreadUtil;

import java.lang.reflect.Field;
import java.lang.reflect.Method;

/**
 * 状态栏兼容模块，解决低版本（Android 5.x / API 22 及以下）把状态栏图标
 * 变成深色的问题。RN 的 StatusBar.setBarStyle 在 API < 23 时会被系统忽略，
 * 导致亮色主题下白底配白图标、图标完全看不见。
 *
 * <p>提供两种深色图标 flag，由设置项选择（适配不同 ROM）：
 * <ul>
 *   <li>darkIcons（深色图标1）：0x08 —— 来自对高德车机版（Auto 9.5.0）的逆向分析，
 *       GKUI 等定制车机 ROM 在 Android 5.1 上用该位实现白底黑图标；标准 AOSP 会忽略该位。</li>
 *   <li>darkIcons2（深色图标2）：0x2000 —— 标准 SYSTEM_UI_FLAG_LIGHT_STATUS_BAR，
 *       API 23+ 原生支持，部分定制 ROM 在 5.x 上也识别该位。</li>
 * </ul>
 *
 * <p><b>重要：本模块只负责状态栏图标的深色/浅色 flag，绝不设置状态栏背景色。</b>
 * 背景色与 translucent（是否透出页面背景图）全部交给 RN 的 StatusBar 组件管理，
 * 否则会破坏带背景主题时状态栏透明、透出背景图的效果。
 * 本项目仅在 Android 6.0（API 23）以下启用该模块与对应设置项。
 */
public class StatusBarCompatModule extends ReactContextBaseJavaModule {

  /** View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR（标准位，深色图标2 / API 23+） */
  private static final int FLAG_LIGHT_STATUS_BAR = 0x00002000;
  /** 低版本（API < 23）定制 ROM / 车机识别的“深色状态栏图标”位（高德算法）
   *  标准 Android 未定义该位（会被忽略），因此普通手机不受影响；
   *  GKUI 等定制系统把它识别为状态栏深色图标开关。 */
  private static final int FLAG_LIGHT_STATUS_BAR_LEGACY = 0x00000008;

  private final Handler mainHandler = new Handler(Looper.getMainLooper());
  private final Application application;

  /** 最近一次由 JS 下发的模式，Activity 恢复时重新应用，避免被系统重置后状态栏变纯黑 */
  private volatile String currentMode = null;
  private volatile boolean hasRequestedMode = false;

  private final Application.ActivityLifecycleCallbacks lifecycleCallbacks =
      new Application.ActivityLifecycleCallbacks() {
        @Override public void onActivityCreated(Activity activity, Bundle savedInstanceState) {}
        @Override public void onActivityStarted(Activity activity) {}
        @Override public void onActivityResumed(Activity activity) {
          if (!hasRequestedMode || activity == null || activity.isFinishing()) return;
          final Window window = activity.getWindow();
          if (window == null) return;
          // 延后一点，等 RN / RNN 自己的状态栏设置先执行完再覆盖图标 flag。
          // 低版本车机较慢，RNN / 系统可能在 resume 之后再改一次，故再补一次。
          final String mode = currentMode;
          mainHandler.postDelayed(() -> applyIconFlag(window, mode), 200);
          mainHandler.postDelayed(() -> applyIconFlag(window, mode), 600);
        }
        @Override public void onActivityPaused(Activity activity) {}
        @Override public void onActivityStopped(Activity activity) {}
        @Override public void onActivitySaveInstanceState(Activity activity, Bundle outState) {}
        @Override public void onActivityDestroyed(Activity activity) {}
      };

  public StatusBarCompatModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.application = (Application) reactContext.getApplicationContext();
    this.application.registerActivityLifecycleCallbacks(lifecycleCallbacks);
  }

  @Override
  public void onCatalystInstanceDestroy() {
    try {
      application.unregisterActivityLifecycleCallbacks(lifecycleCallbacks);
    } catch (Throwable ignored) {
    }
    super.onCatalystInstanceDestroy();
  }

  @NonNull
  @Override
  public String getName() {
    return "StatusBarCompat";
  }

  /**
   * @param mode   auto | darkIcons（深色图标1/0x08） | darkIcons2（深色图标2/0x2000） | darkBg
   * @param isDark 当前是否为暗色主题（保留参数以兼容 JS 接口；背景色已交给 RN 组件）
   */
  @ReactMethod
  public void setCompat(final String mode, final boolean isDark) {
    currentMode = mode;
    hasRequestedMode = true;
    UiThreadUtil.runOnUiThread(() -> {
      Activity activity = getCurrentActivity();
      if (activity == null) return;
      Window window = activity.getWindow();
      if (window == null) return;

      // darkIcons：深色图标1（0x08）；darkIcons2：深色图标2（0x2000）
      // auto / darkBg：清掉本模块加过的深色图标 flag，交回 RN 自身逻辑
      // 四种模式都只改图标 flag，绝不碰状态栏背景色 / translucent
      applyIconFlag(window, mode);
    });
  }

  /**
   * 只写入或清除“深色状态栏图标”flag，不动状态栏背景色。
   * post 到主线程执行，确保晚于 RN 自身的 setSystemUiVisibility 调用。
   * darkIcons(0x08) 与 darkIcons2(0x2000) 由 mode 决定；切换模式时先清掉两个位，避免残留。
   */
  private void applyIconFlag(Window window, String mode) {
    final View decor = window.getDecorView();
    final boolean dark1 = "darkIcons".equals(mode);
    final boolean dark2 = "darkIcons2".equals(mode);
    final boolean dark = dark1 || dark2;

    mainHandler.post(() -> {
      try {
        int flags = decor.getSystemUiVisibility();
        // 先清掉两个深色图标位，保证 1/2/auto 之间切换时干净
        flags &= ~FLAG_LIGHT_STATUS_BAR;
        flags &= ~FLAG_LIGHT_STATUS_BAR_LEGACY;
        if (dark1) flags |= FLAG_LIGHT_STATUS_BAR_LEGACY;
        else if (dark2) flags |= FLAG_LIGHT_STATUS_BAR;
        decor.setSystemUiVisibility(flags);
      } catch (Throwable ignored) {
      }
    });

    // 各 ROM 私有接口作为额外兜底（两种深色模式都想要深色图标，故都调用），全部 try/catch
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      setMiuiDarkMode(window, dark);
      setFlymeDarkMode(window, dark);
      setOppoDarkMode(window, dark);
      setVivoDarkMode(window, dark);
    } else {
      setMiuiDarkMode(window, dark);
      setFlymeDarkMode(window, dark);
    }
  }

  private void setMiuiDarkMode(Window window, boolean dark) {
    try {
      Class<?> layoutParams = Class.forName("android.view.MiuiWindowManager$LayoutParams");
      int flag = layoutParams.getField("EXTRA_FLAG_STATUS_BAR_DARK_MODE").getInt(null);
      Method method = window.getClass().getMethod("setExtraFlags", int.class, int.class);
      method.invoke(window, dark ? flag : 0, flag);
    } catch (Throwable ignored) {
    }
  }

  private void setFlymeDarkMode(Window window, boolean dark) {
    try {
      WindowManager.LayoutParams lp = window.getAttributes();
      Field darkFlag = WindowManager.LayoutParams.class.getDeclaredField("MEIZU_FLAG_DARK_STATUS_BAR_ICON");
      Field meizuFlags = WindowManager.LayoutParams.class.getDeclaredField("meizuFlags");
      darkFlag.setAccessible(true);
      meizuFlags.setAccessible(true);
      int bit = darkFlag.getInt(null);
      int value = meizuFlags.getInt(lp);
      if (dark) value |= bit;
      else value &= ~bit;
      meizuFlags.setInt(lp, value);
      window.setAttributes(lp);
    } catch (Throwable ignored) {
    }
  }

  private void setOppoDarkMode(Window window, boolean dark) {
    try {
      WindowManager.LayoutParams lp = window.getAttributes();
      Field flag = WindowManager.LayoutParams.class.getDeclaredField("OPPO_FLAG_STATUS_BAR_DARK_MODE");
      flag.setAccessible(true);
      int bit = flag.getInt(null);
      lp.flags = dark ? (lp.flags | bit) : (lp.flags & ~bit);
      window.setAttributes(lp);
    } catch (Throwable ignored) {
    }
  }

  private void setVivoDarkMode(Window window, boolean dark) {
    try {
      Method method = window.getClass().getMethod("setStatusBarDarkIcon", boolean.class);
      method.invoke(window, dark);
    } catch (Throwable ignored) {
    }
  }
}
