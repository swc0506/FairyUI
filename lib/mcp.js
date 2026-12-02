// fgui-agent-bridge MCP integration: environment detection, bridge checkout, editor-plugin
// sync, and the configuration-only bundle that carries the MCP row into the profile.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const BRIDGE_REPO = 'https://github.com/Wilson520403/fgui-agent-bridge.git';
export const BUNDLE_NAME = '@local/fgui-mcp';
export const DEFAULT_SERVER_NAME = 'fgui';

/** Run a command, resolving with its exit code and captured output (never rejects on non-zero). */
export function runCommand(command, args, { cwd, timeoutMs = 300000, env } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(command, args, {
        cwd: cwd || undefined,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, ...(env || {}) },
      });
    } catch (error) {
      resolve({ code: -1, stdout: '', stderr: String(error && error.message ? error.message : error) });
      return;
    }
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      resolve({ code: -2, stdout, stderr: `${stderr}\n[timeout after ${timeoutMs}ms]`.trim(), timedOut: true });
    }, timeoutMs);
    child.stdout.on('data', (data) => {
      stdout += data.toString();
    });
    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(error && error.message ? error.message : error) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code === null ? -1 : code, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

function exists(target) {
  try {
    return fs.existsSync(target);
  } catch {
    return false;
  }
}

/** Locate a `uv` executable: explicit config, PATH lookup, then the per-user install path. */
export async function findUv(explicit) {
  if (explicit && exists(explicit)) return explicit;
  const probe = process.platform === 'win32'
    ? await runCommand('where', ['uv'], { timeoutMs: 10000 })
    : await runCommand('which', ['uv'], { timeoutMs: 10000 });
  if (probe.code === 0) {
    const first = probe.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
    if (first && exists(first)) return first;
  }
  const fallback = path.join(os.homedir(), '.local', 'bin', process.platform === 'win32' ? 'uv.exe' : 'uv');
  return exists(fallback) ? fallback : null;
}

export async function findGit() {
  const probe = process.platform === 'win32'
    ? await runCommand('where', ['git'], { timeoutMs: 10000 })
    : await runCommand('which', ['git'], { timeoutMs: 10000 });
  if (probe.code !== 0) return null;
  return probe.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || null;
}

/** Read the bridge version from its pyproject.toml. */
export function bridgeVersion(bridgePath) {
  try {
    const raw = fs.readFileSync(path.join(bridgePath, 'pyproject.toml'), 'utf8');
    const m = raw.match(/^version\s*=\s*"([^"]+)"/m);
    return m ? m[1] : undefined;
  } catch {
    return undefined;
  }
}

export function isBridgeCheckout(bridgePath) {
  return exists(path.join(bridgePath, 'pyproject.toml')) && exists(path.join(bridgePath, 'scripts', 'sync_to_project.py'));
}

/** Bridge plugin installed into a FairyGUI project? */
export function editorPluginInstalled(projectPath) {
  return exists(path.join(projectPath, 'plugins', 'agent-bridge', 'main.js'));
}

/**
 * Find FairyGUI projects: `hint` is used as-is when it holds a .fairy file, otherwise the
 * directory tree under `root` is scanned two levels deep.
 */
export function findProjects(root, maxDepth = 2) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'Library') continue;
      const full = path.join(dir, entry.name);
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.fairy')) out.push(dir);
      else if (entry.isDirectory()) walk(full, depth + 1);
    }
  };
  walk(root, 0);
  return [...new Set(out)];
}

/** Resolve a user-supplied project path (directory containing a .fairy file, or the file itself). */
export function resolveProjectDir(input) {
  if (!input || typeof input !== 'string') return undefined;
  const abs = path.resolve(input.trim().replace(/^"(.*)"$/, '$1'));
  if (!exists(abs)) return undefined;
  if (fs.statSync(abs).isFile()) return path.dirname(abs);
  return abs;
}

/**
 * The DSH profile directory that owns this plugin. `DSH_PROFILE_DIR` is authoritative when the
 * host sets it; the desktop app does not, so fall back to the profile whose
 * `node_modules/<plugin>` link resolves to this plugin's own directory.
 */
export function resolveProfileDir(pluginDir, pluginName = 'dsh-fairyui') {
  const fromEnv = process.env.DSH_PROFILE_DIR;
  if (fromEnv && exists(fromEnv)) return fromEnv;
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  const profiles = path.join(home, 'profiles');
  let entries = [];
  try {
    entries = fs.readdirSync(profiles, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  } catch {
    entries = [];
  }
  const target = (() => {
    try {
      return fs.realpathSync(pluginDir);
    } catch {
      return path.resolve(pluginDir);
    }
  })();
  for (const entry of entries) {
    const link = path.join(profiles, entry.name, 'node_modules', pluginName);
    try {
      if (fs.realpathSync(link) === target) return path.join(profiles, entry.name);
    } catch {
      /* not installed in that profile */
    }
  }
  const profileName = process.env.DSH_PROFILE;
  if (profileName) {
    const named = path.join(profiles, profileName);
    if (exists(named)) return named;
  }
  return path.join(profiles, 'default');
}

/** Profile-scoped state directory for this plugin (declined marker, last config). */
export function stateDir() {
  const dir = path.join(process.env.DSH_FAIRYUI_STATE || stateDirBase(), '.dsh-fairyui');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* ignore */
  }
  return dir;
}

let stateBaseCache;
function stateDirBase() {
  if (stateBaseCache) return stateBaseCache;
  stateBaseCache = resolveProfileDir(process.env.DSH_FAIRYUI_PLUGIN_DIR || path.join(os.homedir(), '.dsh'));
  return stateBaseCache;
}

export function configureState(pluginDir) {
  if (pluginDir) {
    process.env.DSH_FAIRYUI_PLUGIN_DIR = pluginDir;
    stateBaseCache = resolveProfileDir(pluginDir);
  }
  return stateBaseCache;
}

export function declinedMarker() {
  return path.join(stateDir(), 'mcp-declined');
}

export function isDeclined() {
  return exists(declinedMarker());
}

export function setDeclined(value) {
  const file = declinedMarker();
  try {
    if (value) fs.writeFileSync(file, new Date().toISOString(), 'utf8');
    else if (exists(file)) fs.rmSync(file);
  } catch {
    /* ignore */
  }
}

export function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(path.join(stateDir(), 'mcp.json'), 'utf8'));
  } catch {
    return {};
  }
}

/**
 * Project path recorded by a previously installed bundle's patch, used when this profile was
 * set up by hand or before settings were written.
 */
export function projectFromBundlePatch(bundleDir) {
  try {
    const raw = fs.readFileSync(path.join(bundleDir, 'cordis.patch.yml'), 'utf8');
    const m = raw.match(/FGUI_PROJECT_PATH:\s*'([^']+)'/);
    return m ? m[1].replace(/''/g, "'") : undefined;
  } catch {
    return undefined;
  }
}

/** Bridge checkout recorded in the bundle patch (the --project argument of the uv row). */
export function bridgeFromBundlePatch(bundleDir) {
  try {
    const raw = fs.readFileSync(path.join(bundleDir, 'cordis.patch.yml'), 'utf8');
    const m = raw.match(/--project'\s*\n\s*-\s*'([^']+)'/);
    return m ? m[1].replace(/''/g, "'") : undefined;
  } catch {
    return undefined;
  }
}

export function writeSettings(patch) {
  const current = readSettings();
  const next = { ...current, ...patch };
  try {
    fs.writeFileSync(path.join(stateDir(), 'mcp.json'), JSON.stringify(next, null, 2), 'utf8');
  } catch {
    /* ignore */
  }
  return next;
}

// ---------------------------------------------------------------------------
// The configuration-only bundle that inserts the mcp-client row.
// ---------------------------------------------------------------------------

export function bundlePatch({ serverName, uvPath, bridgePath, projectPath }) {
  const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;
  return `- insert:
    - id: fgui-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: ${serverName}
        transport: stdio
        command: ${quote(uvPath)}
        args:
${['run', '--project', bridgePath, 'fgui-agent-mcp'].map((arg) => `          - ${quote(arg)}`).join('\n')}
        env:
          FGUI_PROJECT_PATH: ${quote(projectPath)}
          UV_LINK_MODE: copy
        failOnStartupError: false
        toolCallTimeoutMs: 120000
`;
}

const BUNDLE_MANIFEST = {
  name: BUNDLE_NAME,
  version: '1.0.0',
  private: true,
  type: 'module',
  description:
    'FairyGUI Agent Bridge MCP connection: exposes the fgui-agent-mcp stdio server so the agent can drive a running FairyGUI editor project.',
  exports: { './locale/*.json': './locale/*.json', './icon': './icon.svg' },
  files: ['cordis.patch.yml', 'locale/*.json', 'icon.svg', 'README.md'],
  dsh: { bundle: { patch: './cordis.patch.yml' } },
};

const LOCALE_EN = {
  meta: {
    title: 'FairyGUI Agent Bridge (MCP)',
    description:
      'Connects the fgui-agent-bridge MCP server over stdio so the agent can read and edit a running FairyGUI editor project: layout, lists, controllers, transitions, resources, save verification and publishing. Tools appear as mcp__fgui__*. Requires the FairyGUI editor to have the project open with the agent-bridge editor plugin installed; otherwise status/ping time out. Disabling this plugin disconnects the server and unregisters its tools.',
  },
};

const LOCALE_ZH = {
  meta: {
    title: 'FairyGUI Agent Bridge（MCP）',
    description:
      '通过 stdio 连接 fgui-agent-bridge 的 MCP 服务，让 Agent 读取和编辑正在运行的 FairyGUI Editor 工程：布局、列表、控制器、动效、资源、保存验证与发布。工具以 mcp__fgui__* 出现；需要编辑器打开目标工程且工程内已安装 agent-bridge 编辑器插件，否则 status/ping 会超时。关闭此插件即断开连接并注销这些工具。',
  },
};

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36">
  <rect x="4" y="9" width="11" height="18" rx="2.5" fill="#2f7d5d"/>
  <rect x="21" y="9" width="11" height="18" rx="2.5" fill="#2f7d5d"/>
  <path d="M15 18h6" fill="none" stroke="#2f7d5d" stroke-width="2" stroke-linecap="round"/>
  <circle cx="18" cy="18" r="2.6" fill="#ffffff" stroke="#2f7d5d" stroke-width="1.6"/>
</svg>
`;

export function writeBundle(dir, options) {
  fs.mkdirSync(path.join(dir, 'locale'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(BUNDLE_MANIFEST, null, 2), 'utf8');
  fs.writeFileSync(path.join(dir, 'cordis.patch.yml'), bundlePatch(options), 'utf8');
  fs.writeFileSync(path.join(dir, 'locale', 'en.json'), JSON.stringify(LOCALE_EN, null, 2), 'utf8');
  fs.writeFileSync(path.join(dir, 'locale', 'zh.json'), JSON.stringify(LOCALE_ZH, null, 2), 'utf8');
  fs.writeFileSync(path.join(dir, 'icon.svg'), ICON_SVG, 'utf8');
  fs.writeFileSync(
    path.join(dir, 'README.md'),
    [
      '# fgui-mcp',
      '',
      '由 `dsh-fairyui` 的 `fairyui_mcp` 工具生成的配置型 bundle：把 fgui-agent-bridge 的 MCP 服务接入当前 profile。',
      '',
      `- Bridge 仓库：\`${options.bridgePath}\``,
      `- 目标工程：\`${options.projectPath}\``,
      `- uv：\`${options.uvPath}\``,
      `- serverName：\`${options.serverName}\`（工具前缀 \`mcp__${options.serverName}__\`）`,
      '',
      '重新运行 `fairyui_mcp action=install` 会重写本目录并重新安装；`action=uninstall` 会移除该 bundle（不删除 Bridge 仓库与编辑器插件）。',
      '',
    ].join('\n'),
    'utf8',
  );
  return dir;
}
