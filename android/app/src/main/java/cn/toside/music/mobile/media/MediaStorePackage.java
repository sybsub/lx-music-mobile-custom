package cn.toside.music.mobile.media;

import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.uimanager.ViewManager;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

public class MediaStorePackage implements ReactPackage {

  @Override
  public List<ViewManager> createViewManagers(ReactApplicationContext reactContext) {
    return Collections.emptyList();
  }

  @Override
  public List<NativeModule> createNativeModules(ReactApplicationContext reactContext) {
    // LocalStreamModule 提供 App 内回环 HTTP 音频流与自建 content URI；
    // NativeAudioModule 是低版本车机专用的原生 MediaPlayer 播放内核；
    // ThemeImageModule 在原生侧把主题大图降采样成屏幕尺寸小图 + 缩略图。
    return Arrays.<NativeModule>asList(
        new MediaStoreModule(reactContext),
        new LocalStreamModule(reactContext),
        new NativeAudioModule(reactContext),
        new ThemeImageModule(reactContext));
  }

}
