# 构建折页行舟 Android 版

环境为 Windows x64、PowerShell 7、Node.js 22.14 或更新版本、JDK 21。应用使用 Java 8 语言级别、Android 35 编译与目标平台、最低 Android 8.0（API 26）。界面由 React 和 esbuild 在本地生成，扫码使用 ZXing Core 3.5.3。构建不依赖 Android Studio、Gradle 或云端签名服务。

## 首次构建

从仓库根目录执行以下命令。请将 JDK 路径换成自己的安装目录。

```powershell
npm ci
npm run build:mobile
.\android\build.ps1 -JavaHome "C:\Tools\jdk-21" -Fetch -CreateKey
```

若已设置 `JAVA_HOME`，可以省略 `-JavaHome`。如果已安装 Android SDK，可指定 `-SdkRoot` 或设置 `ANDROID_HOME`，其中须包含 `platforms\android-35\android.jar` 和 `build-tools\35.0.0`。在使用 SDK 前请阅读并遵守 [Android SDK 使用条款](https://developer.android.com/studio#downloads)。构建脚本不会代为接受许可、修改系统配置或安装应用到设备。

`-Fetch` 仅在所需文件缺失时下载。没有指定 SDK 时会从 Google 取得平台 35 修订版 2 和 Windows Build Tools 35.0.0，另外从 Maven Central、ZXing 项目仓库取得扫码库、许可和声明。缓存位置为 `.check\android-build\`。脚本逐个验证固定的 SHA-256 摘要，校验失败会停止。所有文件都在本地后可省略 `-Fetch` 离线构建。

## 日常更新

修改界面后先重新生成 assets。使用同一 Windows 账户和原来的签名资料运行以下命令。

```powershell
npm run build:mobile
.\android\build.ps1 -JavaHome "C:\Tools\jdk-21"
```

脚本完成资源编译、Java 编译、D8 转换、ZIP 对齐、签名和验签，输出 `.check\android-build\Zheye-Writer-Android.apk`。请确认终端里 APK v2、v3 签名均通过，并记录 APK 哈希与证书 SHA-256 指纹。APK 里的 `assets/licenses/` 包含项目 GPL 全文、前端依赖及扫码库声明。

构建时只应在 `android/assets/` 放随软件分发的界面，切勿混入书稿、个人设置、凭据或备份。公开分发请按仓库许可提供匹配的源码及构建脚本。

## 保护签名身份

- `-CreateKey` 只用于新项目首次生成独立的 RSA 3072 位签名密钥。若已有密钥和受保护口令，脚本会继续使用它们。若只剩其中一项，脚本会拒绝构建，不会自动换签。
- `.check\android-build\signing\android-release.p12` 是私钥文件，`android-release.dpapi` 是受当前 Windows 用户保护的随机口令。两项均不进 APK，不能提交到仓库或随安装包分享。不要清空整个 `.check`。
- **换电脑、重装 Windows 或清理此目录前**，请先在原 Windows 用户下将签名密钥妥善迁移到受保护的密钥管理系统，验证可用后再清理。只拷贝这两个文件通常不能跨账户解锁。缺失原签名将无法直接覆盖安装旧版，卸载应用可能删除本机书稿。
- 打包升级版时增加 AndroidManifest.xml 的 `versionCode` 并保留包名 `cn.zheye.writer`。用户更新前宜另存整书备份。

## 验收建议

用独立空白测试设备检查离线启动、中文输入法、前后台切换、重新打开、备份导入导出、扫码权限拒绝和取消配对。以同一局域网中的测试电脑验证双端确认、文件传输、编辑冲突和中途断网，确认未申请同步时没有书稿传输。签名校验只覆盖包体完整性，不能代替设备验收。
