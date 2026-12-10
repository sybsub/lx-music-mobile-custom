package cn.toside.music.mobile;

import android.content.ComponentCallbacks2;
import android.content.res.Configuration;

import com.facebook.drawee.backends.pipeline.Fresco;
import com.facebook.react.PackageList;
import com.facebook.react.flipper.ReactNativeFlipper;
import com.reactnativenavigation.NavigationApplication;
import com.facebook.react.ReactNativeHost;
import com.facebook.react.ReactPackage;
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint;
import com.reactnativenavigation.react.NavigationReactNativeHost;
import java.util.List;

import cn.toside.music.mobile.cache.CachePackage;
import cn.toside.music.mobile.crypto.CryptoPackage;
import cn.toside.music.mobile.drawer.DrawerScrimPackage;
import cn.toside.music.mobile.lyric.LyricPackage;
import cn.toside.music.mobile.media.MediaStorePackage;
import cn.toside.music.mobile.statusbar.StatusBarCompatPackage;
import cn.toside.music.mobile.userApi.UserApiPackage;
import cn.toside.music.mobile.utils.UtilsPackage;

public class MainApplication extends NavigationApplication {

  private final ReactNativeHost mReactNativeHost =
      new NavigationReactNativeHost(this) {
        @Override
        public boolean getUseDeveloperSupport() {
          return BuildConfig.DEBUG;
        }

        @Override
        protected List<ReactPackage> getPackages() {
          @SuppressWarnings("UnnecessaryLocalVariable")
          List<ReactPackage> packages = new PackageList(this).getPackages();
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // packages.add(new MyReactNativePackage());
          packages.add(new CachePackage());
          packages.add(new LyricPackage());
          packages.add(new UtilsPackage());
          packages.add(new CryptoPackage());
          packages.add(new UserApiPackage());
          packages.add(new MediaStorePackage());
          packages.add(new StatusBarCompatPackage());
          packages.add(new DrawerScrimPackage());
          return packages;
        }

        @Override
        protected String getJSMainModuleName() {
          return "index";
        }

        @Override
        protected boolean isNewArchEnabled() {
          return BuildConfig.IS_NEW_ARCHITECTURE_ENABLED;
        }

        @Override
        protected Boolean isHermesEnabled() {
          return BuildConfig.IS_HERMES_ENABLED;
        }
      };

  @Override
  public ReactNativeHost getReactNativeHost() {
    return mReactNativeHost;
  }

  @Override
  public void onCreate() {
    super.onCreate();

    if (BuildConfig.IS_NEW_ARCHITECTURE_ENABLED) {
      // If you opted-in for the New Architecture, we load the native entry point for this app.
      DefaultNewArchitectureEntryPoint.load();
    }
    ReactNativeFlipper.initializeFlipper(this, getReactNativeHost().getReactInstanceManager());

    // 系统内存紧张时主动释放 Fresco 图片内存缓存，避免被系统直接杀进程。
    // 磁盘缓存不清，回看时从磁盘重新解码即可，不影响功能。
    registerComponentCallbacks(new ComponentCallbacks2() {
      @Override
      public void onTrimMemory(int level) {
        // 前台内存紧张(LOW/CRITICAL) 或 应用进入后台(BACKGROUND/MODERATE/COMPLETE) 时清理
        if ((level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW &&
             level <= ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL) ||
            level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND) {
          clearFrescoMemoryCache();
        }
      }

      @Override
      public void onLowMemory() {
        clearFrescoMemoryCache();
      }

      @Override
      public void onConfigurationChanged(Configuration newConfig) {}
    });
  }

  private void clearFrescoMemoryCache() {
    try {
      if (Fresco.hasBeenInitialized()) {
        Fresco.getImagePipeline().clearMemoryCaches();
      }
    } catch (Exception ignored) {
      // Fresco 尚未初始化或已释放时忽略，避免影响应用运行
    }
  }
}
