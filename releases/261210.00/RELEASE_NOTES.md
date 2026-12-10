# 261210.00

个人定制分支的第一个发布版本，基于 [lyswhut/lx-music-mobile](https://github.com/lyswhut/lx-music-mobile) v1.9.4，参考了 [WalnutBai/lx-lxwalnut-music-mobile](https://github.com/WalnutBai/lx-lxwalnut-music-mobile)。

## 安装说明

- **与原版同包名**（`cn.toside.music.mobile`），**不能与原版 LX Music 共存**。安装本包会覆盖已安装的原版。
- 本包与原版使用相同签名（Android Debug 签名），可直接覆盖安装，无需卸载。
- 根据你的设备架构选择一个 APK 安装即可；不确定选哪个就装 `universal`（通用版，体积最大但兼容所有架构）。

| 文件 | 适用架构 |
|---|---|
| `lx-music-mobile-v1.9.4-universal.apk` | 通用（含全部架构） |
| `lx-music-mobile-v1.9.4-arm64-v8a.apk` | ARM 64 位（绝大多数现代手机 / 车机） |
| `lx-music-mobile-v1.9.4-armeabi-v7a.apk` | ARM 32 位（老设备） |
| `lx-music-mobile-v1.9.4-x86.apk` | x86 32 位（部分模拟器 / 车机） |
| `lx-music-mobile-v1.9.4-x86_64.apk` | x86 64 位（部分模拟器 / 车机） |

## 本分支包含的主要改动

- 同步上游 1.9.3 / 1.9.4 的修复，版本号升至 1.9.4
- 修复自定义源「清除全部」后管理窗口消失的问题
- 新增 Android 5.1 / GKUI 19 车机状态栏兼容设置（默认、强制深色图标、深色底色兜底，仅 Android 6.0 以下显示）
- 修复横竖屏侧栏背景不一致，抽屉改为透出主题背景图
- 新增系统内存紧张时的图片缓存释放回调（`onTrimMemory`）
- 签名文件随源码提供，克隆后可直接编译出可覆盖安装的包

## 校验

- 版本名：`1.9.4`，内部版本号：`81`（ABI 分包 81001~81004）
- 签名：`CN=Android Debug`（与原版相同）
- 5 个 APK 均已通过签名验证
