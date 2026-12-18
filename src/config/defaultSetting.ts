import { isLowApiDevice } from './constant'

const defaultSetting: LX.AppSetting = {
  version: '2.2',
  'common.isAutoTheme': false,
  'common.langId': null,
  'common.apiSource': '',
  'common.sourceNameType': 'alias',
  'common.shareType': 'system',
  'common.isAgreePact': false,
  'common.autoHidePlayBar': true,
  'common.drawerLayoutPosition': 'left',
  'common.homePageScroll': true,
  'common.allowProgressBarSeek': true,
  'common.showBackBtn': false,
  'common.showExitBtn': true,
  'common.useSystemFileSelector': true,
  'common.alwaysKeepStatusbarHeight': false,
  // 状态栏兼容：默认跟随系统，手机/高版本不受影响；车机用户可在主题设置里切换
  'common.statusBarCompat': 'auto',

  'player.startupAutoPlay': false,
  'player.startupPushPlayDetailScreen': false,
  'player.togglePlayMethod': 'listLoop',
  'player.playQuality': '128k',
  'player.isSavePlayTime': false,
  'player.volume': 1,
  'player.playbackRate': 1,
  'player.cacheSize': '1024',
  'player.timeoutExit': '',
  'player.timeoutExitPlayed': true,
  'player.isAutoCleanPlayedList': false,
  'player.isHandleAudioFocus': true,
  'player.isEnableAudioOffload': false,
  // 低版本车机(GKUI Android 5.x)的 Media3 解不了无损格式，首次安装默认用系统原生内核；
  // 高版本一律 Media3。此键不写入设置备份白名单，导入数据不会覆盖设备本地的选择。
  'player.audioEngine': isLowApiDevice() ? 'native' : 'media3',
  // 低版本车机默认开启在线音质保护（无损自动降 320K），关闭后可能播放失败
  'player.lowApiQualityLimit': true,
  'player.isShowLyricTranslation': false,
  'player.isShowLyricRoma': false,
  'player.isShowNotificationImage': true,
  'player.isS2t': false,
  'player.isShowBluetoothLyric': false,
  'player.isShowBluetoothFullLyric': false,

  // 'playDetail.isZoomActiveLrc': false,
  // 'playDetail.isShowLyricProgressSetting': false,
  'playDetail.style.align': 'left',
  'playDetail.vertical.style.lrcFontSize': 210,
  'playDetail.horizontal.style.lrcFontSize': 220,
  'playDetail.isShowLyricProgressSetting': false,

  'desktopLyric.enable': false,
  'desktopLyric.isLock': false,
  'desktopLyric.width': 100,
  'desktopLyric.maxLineNum': 5,
  'desktopLyric.isSingleLine': false,
  'desktopLyric.showToggleAnima': true,
  'desktopLyric.position.x': 0,
  'desktopLyric.position.y': 0,
  'desktopLyric.textPosition.x': 'left',
  'desktopLyric.textPosition.y': 'top',
  'desktopLyric.style.fontSize': 180,
  'desktopLyric.style.opacity': 100,
  'desktopLyric.style.lyricUnplayColor': 'rgba(255, 255, 255, 1)',
  'desktopLyric.style.lyricPlayedColor': 'rgba(7, 197, 86, 1)',
  'desktopLyric.style.lyricShadowColor': 'rgba(0, 0, 0, 0.6)',

  'search.isShowHotSearch': false,
  'search.isShowHistorySearch': false,

  'list.isClickPlayList': false,
  'list.isShowSource': true,
  'list.isShowAlbumName': false,
  'list.isShowInterval': true,
  'list.isSaveScrollLocation': true,
  'list.addMusicLocationType': 'top',

  'download.fileName': '歌名 - 歌手',

  'sync.enable': false,

  // 'theme.id': 'blue_plus',
  'theme.id': 'green',
  'theme.lightId': 'green',
  'theme.darkId': 'black',
  'theme.hideBgDark': false,
  'theme.dynamicBg': false,
  'theme.fontShadow': false,
  // 默认仍显示主题图片；万一低配车机还卡，用户在主题页一键开启纯色背景
  'theme.lowApiSolidBackground': false,
  // 低版本车机切主题会触发全树重建、老 GPU 纹理层层累积导致卡死。
  // 开启后切主题只记录选择，重启应用才真正生效。与设备绑定，不进备份。
  'theme.lowApiDeferThemeApply': true,
  // 默认保持播放栏原有的纯色不透明底，开启后才与页面背景连成一体
  'theme.unifyPlayerBar': false,

  // 低配兼容开关：首次安装时按设备 API 决定默认值（API<=22 开，高版本关），
  // 之后由用户设置决定，可在主题设置页手动关闭。切换需重启应用生效，不进设置备份。
  'compat.flatCoverCell': isLowApiDevice(),
  'compat.resizeCover': isLowApiDevice(),
}


// 使用新年皮肤
if (new Date().getMonth() < 2) {
  defaultSetting['theme.id'] = 'happy_new_year'
  defaultSetting['desktopLyric.style.lyricPlayedColor'] = 'rgba(255, 18, 34, 1)'
}

export default defaultSetting
