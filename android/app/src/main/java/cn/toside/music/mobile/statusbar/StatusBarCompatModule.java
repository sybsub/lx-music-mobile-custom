package cn.toside.music.mobile.statusbar;

import android.app.Activity;
import android.os.Build;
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
 * <p>flag 算法来自对高德地图车机版（Auto 9.5.0）的逆向分析：
 * <ul>
 *   <li>API >= 23：标准 SYSTEM_UI_FLAG_LIGHT_STATUS_BAR = 0x2000；</li>
 *   <li>API < 23：改用 0x08（车机 / 定制 ROM 识别的深色图标位），
 *       这正是高德在 GKUI 19 / Android 5.1 上实现白底黑图标的关键。</li>
 * </ul>
 *
 * <p><b>重要：本模块只负责状态栏图标的深色/浅色 flag，绝不设置状态栏背景色。</b>
 * 背景色与 translucent（是否透出页面背景图）全部交给 RN 的 StatusBar 组件管理，
 * 否则会破坏带背景主题时状态栏透明、透出背景图的效果。
 * 本项目仅在 Android 6.0（API 23）以下启用该模块与对应设置项。
 */
public class StatusBarCompatModule extends ReactContextBaseJavaModule {

  /** View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR（API 23+ 标准位） */
  private static final int FLAG_LIGHT_STATUS_BAR = 0x00002000;
  /** 低版本（API < 23）定制 ROM / 车机识别的“深色状态栏图标”位（高德算法）
   *  标准 Android 未定义该位（会被忽略），因此普通手机不受影响；
   *  GKUI 等定制系统把它识别为状态栏深色图标开关。 */
  private static final int FLAG_LIGHT_STATUS_BAR_LEGACY = 0x00000008;

  private final Handler mainHandler = new Handler(Looper.getMainLooper());

  public StatusBarCompatModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @NonNull
  @Override
  public String getName() {
    return "StatusBarCompat";
  }

  /**
   * @param mode   auto | darkIcons | darkBg
   * @param isDark 当前是否为暗色主题（保留参数以兼容 JS 接口；背景色已交给 RN 组件）
   */
  @ReactMethod
  public void setCompat(final String mode, final boolean isDark) {
    UiThreadUtil.runOnUiThread(() -> {
      Activity activity = getCurrentActivity();
      if (activity == null) return;
      Window window = activity.getWindow();
      if (window == null) return;

      // darkIcons：深色图标；auto / darkBg：浅色（白色）图标
      // - auto：清掉本模块加过的深色图标 flag，交回 RN 自身逻辑
      // - darkBg：深色状态栏底色由 RN 的 StatusBar 组件设置，这里配白色图标
      // 三者都只改图标 flag，绝不碰状态栏背景色 / translucent
      applyIconFlag(window, "darkIcons".equals(mode));
    });
  }

  /**
   * 只写入或清除“深色状态栏图标”flag，不动状态栏背景色。
   * post 到主线程执行，确保晚于 RN 自身的 setSystemUiVisibility 调用。
   */
  private void applyIconFlag(Window window, boolean dark) {
    final View decor = window.getDecorView();
    final boolean isLegacy = Build.VERSION.SDK_INT < Build.VERSION_CODES.M;

    mainHandler.post(() -> {
      try {
        int flags = decor.getSystemUiVisibility();
        if (isLegacy) {
          if (dark) flags |= FLAG_LIGHT_STATUS_BAR_LEGACY;
          else flags &= ~FLAG_LIGHT_STATUS_BAR_LEGACY;
        } else {
          if (dark) flags |= FLAG_LIGHT_STATUS_BAR;
          else flags &= ~FLAG_LIGHT_STATUS_BAR;
        }
        decor.setSystemUiVisibility(flags);
      } catch (Throwable ignored) {
      }
    });

    // 各 ROM 私有接口作为额外兜底（部分 ROM 仍依赖这些），全部 try/catch
    if (isLegacy) {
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
