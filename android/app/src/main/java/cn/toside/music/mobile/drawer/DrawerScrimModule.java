package cn.toside.music.mobile.drawer;

import android.graphics.Color;
import android.view.View;

import androidx.annotation.NonNull;
import androidx.drawerlayout.widget.DrawerLayout;

import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.UiThreadUtil;
import com.facebook.react.uimanager.UIManagerModule;

/**
 * 精确清除指定 DrawerLayout 的原生 scrim 遮罩。
 *
 * <p>背景：RN 0.73 的 DrawerLayoutAndroid 打开抽屉时，底层 androidx DrawerLayout
 * 会在内容层之上绘制一层默认 0x99000000（约 60% 黑）的 scrim，且 RN 没有暴露
 * scrim 的 JS 属性。竖屏首页抽屉用 drawerBackgroundColor="transparent" 想透出
 * 主题背景图时，透出的其实是这层黑罩，导致整屏发黑、菜单文字看不清；而横屏
 * Aside 是常驻组件、没有 DrawerLayout，所以能干净透出背景图。
 *
 * <p>本模块只接收调用方显式传入的 react view tag，只修改那一个 DrawerLayout，
 * 不影响歌单/排行榜等使用实色抽屉背景的页面（它们的 scrim 是合理的）。
 */
public class DrawerScrimModule extends ReactContextBaseJavaModule {

  public DrawerScrimModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @NonNull
  @Override
  public String getName() {
    return "DrawerScrim";
  }

  /**
   * 把指定 tag 的 DrawerLayout 的 scrim 设为透明。
   * 用 UIManagerModule.resolveView 解析 react tag（R8 混淆后仍能工作，因为用的是公开 API），
   * 而非 findViewById，避免依赖资源 id。
   */
  @ReactMethod
  public void clearScrim(final int reactTag) {
    UiThreadUtil.runOnUiThread(() -> {
      try {
        ReactApplicationContext context = getReactApplicationContext();
        UIManagerModule uiManager = context.getNativeModule(UIManagerModule.class);
        if (uiManager == null) return;
        View view = uiManager.resolveView(reactTag);
        if (view instanceof DrawerLayout) {
          ((DrawerLayout) view).setScrimColor(Color.TRANSPARENT);
          ((DrawerLayout) view).invalidate();
        }
      } catch (Throwable ignored) {
      }
    });
  }
}
