/**
 * 定制分支补丁：react-native-file-system (lyswhut fork, commit fcb0e6f)
 *
 * 目的：
 *  1. 新增 NativeModules.FileSystemModule.openDocuments()，支持系统文件选择器多选文件，
 *     并把每个 Uri 复制到 toPath 目录后返回 FileType 数组（音源批量导入用）。
 *     原库的 openDocument() 虽然会设置 EXTRA_ALLOW_MULTIPLE，但 onActivityResult 只读
 *     data.getData()，多选时只会拿到第一个文件，所以这里独立新增一个方法，完全不动原方法。
 *  2. 修复 FsFile.ls() 在低版本 Android（尤其 API 21/22 的 USB OTG DocumentsProvider）上
 *     DocumentFile.listFiles() 返回 null 导致的 NPE 闪退，并给单层目录返回条目加软上限，
 *     避免大目录一次性构造海量对象造成 OOM / 主线程 ANR。
 *
 * 特性：
 *  - 幂等：已打过补丁则跳过；可重复执行（每次 npm install 都会跑）。
 *  - 容错：node_modules 不存在或源码结构变化时只打印警告，不阻断 npm install。
 *  - 只改 node_modules，不修改本仓库任何已有源码，方便后续同步上游。
 */
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const moduleDir = path.join(root, 'node_modules', 'react-native-file-system', 'android', 'src', 'main', 'java', 'com', 'filesystem')
const moduleFile = path.join(moduleDir, 'FileSystemModule.java')
const fsFileFile = path.join(moduleDir, 'FsFile.java')

const MARKER = 'LXM-CUSTOM-PATCH'

const warn = (msg) => console.warn(`[patch-file-system] ${msg}`)
const log = (msg) => console.log(`[patch-file-system] ${msg}`)

// ---------------------------------------------------------------------------
// 1. FileSystemModule.java -> 新增 openDocuments
// ---------------------------------------------------------------------------
const openDocumentsMethod = `
  /**
   * ${MARKER}: multi-select document picker.
   * Returns an array of FileType (each with "data" = copied local path).
   */
  @ReactMethod
  public void openDocuments(ReadableMap options, final Promise promise) {
    try {
      Bundle bundle = Arguments.toBundle(options);
      if (bundle == null) {
        promise.reject("-1", "options is null");
        return;
      }
      final String toPath = bundle.getString("toPath", null);

      String[] mimeTypes;
      ReadableArray mimeTypesArr = options.getArray("mimeTypes");
      if (mimeTypesArr == null) {
        ReadableArray extTypesArr = options.getArray("extTypes");
        if (extTypesArr == null || extTypesArr.size() < 1) {
          mimeTypes = new String[]{"*/*"};
        } else {
          ArrayList<String> mt = new ArrayList<>();
          for (Object e : extTypesArr.toArrayList()) {
            String mime = Utils.getMimeTypeFromExt((String) e);
            if (mime != null) mt.add(mime);
          }
          mimeTypes = mt.isEmpty() ? new String[]{"*/*"} : mt.toArray(new String[0]);
        }
      } else {
        mimeTypes = mimeTypesArr.toArrayList().toArray(new String[0]);
      }

      Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
      intent.addCategory(Intent.CATEGORY_OPENABLE);
      if (mimeTypes.length == 1) intent.setType(mimeTypes[0]);
      else {
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes);
      }
      intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
      intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

      if (activityEventListener != null) reactContext.removeActivityEventListener(activityEventListener);
      activityEventListener = new ActivityEventListener() {
        @Override
        public void onActivityResult(Activity activity, int requestCode, int resultCode, Intent data) {
          if (requestCode != REQUEST_CODE) {
            promise.reject("-1", "open documents failed, code: " + requestCode);
          } else if (resultCode == Activity.RESULT_CANCELED) {
            promise.resolve(null);
          } else if (resultCode != Activity.RESULT_OK) {
            promise.reject("-1", "open documents result failed: " + resultCode);
          } else if (data == null) {
            promise.reject("-1", "data is null.");
          } else {
            final ArrayList<Uri> uris = new ArrayList<>();
            android.content.ClipData clip = data.getClipData();
            if (clip != null) {
              // 硬上限，防止一次选择过多文件把低内存设备压垮
              int count = Math.min(clip.getItemCount(), 100);
              for (int i = 0; i < count; i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) uris.add(u);
              }
            }
            // 部分老版本 DocumentsUI 只实现 getData()，这里做单选兜底
            if (uris.isEmpty()) {
              Uri single = data.getData();
              if (single != null) uris.add(single);
            }
            if (uris.isEmpty()) {
              promise.reject("-1", "uri is null.");
            } else {
              try {
                // 复用库自身的 runTask（已处理线程池、主线程回调与异常 promise.reject），
                // 避免自定义泛型 lambda 在低版本编译工具链上的推断差异
                Callable<Object> callable = () -> {
                  if (toPath == null) throw new java.io.IOException("toPath is required for multi select");
                  java.io.File dir = new java.io.File(toPath);
                  if (!dir.exists() && !dir.mkdirs()) throw new java.io.IOException("cannot create temp dir");
                  WritableArray result = Arguments.createArray();
                  for (int i = 0; i < uris.size(); i++) {
                    Uri uri = uris.get(i);
                    DocumentFile df = DocumentFile.fromSingleUri(reactContext, uri);
                    if (df == null) continue;
                    WritableMap params = Utils.buildDocumentFile(df);
                    String name = df.getName();
                    if (name == null || name.length() == 0) name = "file_" + i;
                    name = name.replaceAll("[^a-zA-Z0-9._-]", "_");
                    // 前缀序号，避免同名文件互相覆盖
                    java.io.File dest = new java.io.File(dir, i + "_" + name);
                    try (java.io.InputStream in = reactContext.getContentResolver().openInputStream(uri);
                         java.io.OutputStream out = new java.io.FileOutputStream(dest)) {
                      if (in == null) throw new java.io.IOException("cannot open uri: " + uri);
                      byte[] buffer = new byte[8192];
                      int len;
                      while ((len = in.read(buffer)) > 0) out.write(buffer, 0, len);
                    }
                    params.putString("data", dest.getAbsolutePath());
                    result.pushMap(params);
                  }
                  return result;
                };
                AsyncTask.runTask(callable, promise);
              } catch (Exception err) {
                promise.reject("-1", err.getMessage());
              }
            }
          }
          reactContext.removeActivityEventListener(activityEventListener);
          activityEventListener = null;
        }

        @Override
        public void onNewIntent(Intent intent) {
        }
      };
      reactContext.addActivityEventListener(activityEventListener);
      Objects.requireNonNull(reactContext.getCurrentActivity()).startActivityForResult(intent, REQUEST_CODE);
    } catch (Exception e) {
      promise.reject("ERROR", e.getMessage());
    }
  }

`

const patchModule = () => {
  if (!fs.existsSync(moduleFile)) {
    warn(`skip: ${moduleFile} not found (run after npm install)`)
    return false
  }
  let src = fs.readFileSync(moduleFile, 'utf8')
  if (src.includes('public void openDocuments(')) {
    log('FileSystemModule.java already patched (openDocuments exists)')
    return true
  }
  const anchor = '  @ReactMethod\n  public void openDocument(ReadableMap options, final Promise promise) {'
  const crlfAnchor = '  @ReactMethod\r\n  public void openDocument(ReadableMap options, final Promise promise) {'
  let used = anchor
  if (!src.includes(anchor)) {
    used = crlfAnchor
    if (!src.includes(crlfAnchor)) {
      warn('FileSystemModule.java: cannot find openDocument() anchor, patch skipped. Multi-select via system picker will be unavailable (built-in picker multi-select still works).')
      return false
    }
  }
  // openDocuments 用到 Callable<Object>，确保 import 存在（上游版本若调整了 import 也能正常工作）
  if (!src.includes('import java.util.concurrent.Callable;')) {
    src = src.replace('package com.filesystem;', 'package com.filesystem;\n\nimport java.util.concurrent.Callable;')
  }
  const nl = used === crlfAnchor ? '\r\n' : '\n'
  const method = nl === '\r\n' ? openDocumentsMethod.replace(/\n/g, '\r\n') : openDocumentsMethod
  src = src.replace(used, method + used)
  fs.writeFileSync(moduleFile, src, 'utf8')
  log('FileSystemModule.java: added openDocuments() (multi-select)')
  return true
}

// ---------------------------------------------------------------------------
// 2. FsFile.java -> 修复 DocumentFile.listFiles() 返回 null 的 NPE + 条目上限
// ---------------------------------------------------------------------------
const lsOld = `      if (!this.dFile.canRead()) throw new IOException("permission denied");
      DocumentFile[] files = this.dFile.listFiles();
      for (DocumentFile f: files) list.add(new FsFile(this.context, f));`

const lsNew = `      if (this.dFile == null) throw new IOException("document file is null");
      if (!this.dFile.canRead()) throw new IOException("permission denied");
      // ${MARKER}: on API 21/22 some USB OTG DocumentsProviders return null here,
      // which used to crash the whole process with a NullPointerException.
      DocumentFile[] files = this.dFile.listFiles();
      if (files != null) {
        // 软上限，避免超大目录一次性构造海量对象导致 OOM / 主线程 ANR
        int limit = Math.min(files.length, 5000);
        for (int i = 0; i < limit; i++) {
          if (files[i] != null) list.add(new FsFile(this.context, files[i]));
        }
      }`

const patchFsFile = () => {
  if (!fs.existsSync(fsFileFile)) {
    warn(`skip: ${fsFileFile} not found (run after npm install)`)
    return false
  }
  let src = fs.readFileSync(fsFileFile, 'utf8')
  if (src.includes(MARKER)) {
    log('FsFile.java already patched (ls null-guard exists)')
    return true
  }
  const normalize = (s) => s.replace(/\r\n/g, '\n')
  if (!normalize(src).includes(normalize(lsOld))) {
    warn('FsFile.java: cannot find ls() target code, null-guard patch skipped.')
    return false
  }
  const crlf = src.includes('\r\n')
  const oldStr = crlf ? lsOld.replace(/\n/g, '\r\n') : lsOld
  const newStr = crlf ? lsNew.replace(/\n/g, '\r\n') : lsNew
  src = src.replace(oldStr, newStr)
  fs.writeFileSync(fsFileFile, src, 'utf8')
  log('FsFile.java: added listFiles() null-guard and 5000 entries soft limit')
  return true
}

const main = () => {
  if (!fs.existsSync(path.join(root, 'node_modules'))) {
    warn('node_modules not found, nothing to patch. Run `npm install` to apply.')
    return
  }
  patchModule()
  patchFsFile()
}

main()
