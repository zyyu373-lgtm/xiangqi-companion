// 构建可侧载安装的 Android APK（无需 Android Studio）。
// 流程：同步第三方静态资源 → npx cap sync android → Gradle assembleDebug → 复制到 release/ 并输出 SHA-256。
// 环境变量（可按需设置；JAVA_HOME/ANDROID_HOME 未设置时还会查找用户目录下的常见安装位置）：
//   JAVA_HOME       JDK 21+
//   ANDROID_HOME    含 platforms 与 build-tools 的 Android SDK
//   GRADLE_BIN      Gradle 可执行文件或 gradle.bat；未设置时尝试 GRADLE_HOME，最后使用项目 Gradle wrapper。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = os.homedir();
const isWin = process.platform === 'win32';
const exe = (name) => (isWin ? `${name}.cmd` : name);
const exists = (file) => fs.existsSync(file);

function findJavaHome() {
  if (process.env.JAVA_HOME && exists(path.join(process.env.JAVA_HOME, 'bin', isWin ? 'java.exe' : 'java'))) return process.env.JAVA_HOME;
  for (const base of [path.join(home, '.jdks'), path.join(home, '.sdkman', 'candidates', 'java')]) {
    if (!exists(base)) continue;
    for (const name of fs.readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().reverse()) {
      const candidate = path.join(base, name);
      if (exists(path.join(candidate, 'bin', isWin ? 'java.exe' : 'java'))) return candidate;
    }
  }
  return null;
}

function findAndroidHome() {
  const fromEnv = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (fromEnv && exists(fromEnv)) return fromEnv;
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  return [path.join(local, 'Android', 'Sdk'), path.join(home, 'Android', 'Sdk')].find(exists) || null;
}

function findGradle() {
  if (process.env.GRADLE_BIN) return process.env.GRADLE_BIN;
  if (process.env.GRADLE_HOME) {
    const fromHome = path.join(process.env.GRADLE_HOME, 'bin', isWin ? 'gradle.bat' : 'gradle');
    if (exists(fromHome)) return fromHome;
  }
  return path.join(root, 'android', isWin ? 'gradlew.bat' : 'gradlew');
}

const javaHome = findJavaHome();
const androidHome = findAndroidHome();
const gradle = findGradle();
if (!javaHome) { console.error('未找到 JDK 21。请安装 JDK 并设置 JAVA_HOME。'); process.exit(1); }
if (!androidHome) { console.error('未找到 Android SDK。请安装并设置 ANDROID_HOME。'); process.exit(1); }
if (!exists(gradle)) { console.error(`未找到 Gradle：${gradle}。请设置 GRADLE_BIN。`); process.exit(1); }
if (!exists(path.join(root, 'android', 'gradlew.bat')) && isWin) { console.error('未找到 android 工程，请先执行 npx cap add android。'); process.exit(1); }

const env = { ...process.env, JAVA_HOME: javaHome, ANDROID_HOME: androidHome, ANDROID_SDK_ROOT: androidHome };
if (!env.GRADLE_USER_HOME && exists(path.join(home, '.gradle', 'caches'))) env.GRADLE_USER_HOME = path.join(home, '.gradle');
const run = (command, args, cwd, extraEnv = env) => {
  console.log(`\n> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { cwd, env: extraEnv, stdio: 'inherit', shell: isWin });
  if (result.error) { console.error(result.error.message); process.exit(1); }
  if (result.status !== 0) process.exit(result.status ?? 1);
};
const capture = (command, args, extraEnv = env) => {
  const result = spawnSync(command, args, { env: extraEnv, encoding: 'utf8', shell: isWin });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || '').trim() || `${command} 失败`);
  return result.stdout;
};

console.log(`JDK：${javaHome}\nAndroid SDK：${androidHome}\nGradle：${gradle}`);
run(isWin ? 'node.exe' : 'node', ['scripts/sync-vendor.mjs'], root);
run(exe('npx'), ['cap', 'sync', 'android'], root);
// Android Gradle 插件在 Windows 上拒绝含非 ASCII 字符的工程路径。
// 若项目路径含中文等字符，临时创建一个纯 ASCII 的 NTFS 目录联接指向项目；构建后只删除联接本身，不触碰项目文件。
let buildRoot = root;
let junction = null;
if (isWin && /[^\x00-\x7F]/.test(root)) {
  junction = path.join(os.tmpdir(), `banyi-android-build-${process.pid}`);
  if (/[^\x00-\x7F]/.test(junction)) { console.error(`临时目录仍含非 ASCII 字符：${junction}；请把 TEMP 设为纯英文路径后重试。`); process.exit(1); }
  if (exists(junction)) { console.error(`临时联接路径已存在：${junction}`); process.exit(1); }
  execFileSync('cmd.exe', ['/c', 'mklink', '/J', junction, root], { windowsHide: true, stdio: 'ignore' });
  buildRoot = junction;
  console.log(`构建路径：${junction} → ${root}（仅用于绕过 Gradle 的路径限制）`);
}
let gradleRun;
try {
  console.log(`\n> ${gradle} assembleDebug --console=plain`);
  gradleRun = spawnSync(gradle, ['assembleDebug', '--console=plain'], { cwd: path.join(buildRoot, 'android'), env, stdio: 'inherit', shell: isWin });
  if (gradleRun.error) throw gradleRun.error;
} finally {
  if (junction) {
    try { fs.rmdirSync(junction); } catch (error) { console.warn(`未能移除临时目录联接 ${junction}：${error.message}`); }
  }
}
if (gradleRun.status !== 0) process.exit(gradleRun.status ?? 1);

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const built = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (!exists(built)) { console.error(`构建结束但没有找到 APK：${built}`); process.exit(1); }
const releaseDir = path.join(root, 'release');
fs.mkdirSync(releaseDir, { recursive: true });
const apkName = `banyi-${pkg.version}-android.apk`;
const target = path.join(releaseDir, apkName);
fs.copyFileSync(built, target);
const digest = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
fs.writeFileSync(path.join(releaseDir, 'SHA256SUMS.txt'), `${digest} *${apkName}\n`, 'utf8');

// 用 Android SDK 自带工具检查清单、签名与对齐；检查输出留在构建日志里便于复核。
const buildToolsRoot = path.join(androidHome, 'build-tools');
const aaptName = isWin ? 'aapt2.exe' : 'aapt2';
const buildTools = fs.readdirSync(buildToolsRoot).filter((name) => exists(path.join(buildToolsRoot, name, aaptName))).sort().pop();
if (buildTools) {
  const tools = path.join(buildToolsRoot, buildTools);
  const tool = (name) => path.join(tools, isWin ? (name === 'apksigner' ? 'apksigner.bat' : `${name}.exe`) : name);
  const badging = capture(tool('aapt2'), ['dump', 'badging', target]);
  console.log(`\n${badging.split(/\r?\n/).filter((line) => /^(package:|sdkVersion:|targetSdkVersion:|application-label:|launchable-activity:)/.test(line)).join('\n')}`);
  console.log(capture(tool('apksigner'), ['verify', '--verbose', '--print-certs', target]).split(/\r?\n/).slice(0, 10).join('\n'));
  try {
    const aligned = spawnSync(tool('zipalign'), ['-c', '-v', '4', target], { encoding: 'utf8' });
    console.log(`zipalign：${aligned.status === 0 ? '通过（4 字节对齐）' : '未通过，请检查输出'}`);
    if (aligned.status !== 0) process.exitCode = 1;
  } catch (error) { console.warn(`zipalign 未执行：${error.message}`); }
}
console.log(`\nAPK：${path.relative(root, target)}（${(fs.statSync(target).size / 1048576).toFixed(1)} MB）`);
console.log(`SHA-256：${digest}`);
