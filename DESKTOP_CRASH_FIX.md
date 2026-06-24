# 桌面版 App 崩溃：`Model not found gpt-5.5`

## 现象

桌面版 App 在重新连接后报错并崩溃，错误信息类似：

```text
unexpected status 404 Not Found: Model not found gpt-5.5, url: https://chatgpt.com/backend-api/codex/responses
```

## 已提供的可操作修复

本仓库新增了 `scripts/fix-desktop-model-config.mjs`，用于扫描桌面 App 配置和 Electron/Chromium 本地存储文件中残留的 `gpt-5.5`，并可将其替换成可配置的默认模型。写入前会默认创建 `.bak` 备份。

先执行 dry run，确认哪些文件会被修改：

```sh
npm run fix:desktop-model -- ~/.config
```

确认无误后再写入：

```sh
npm run fix:desktop-model -- --write --model gpt-5.2 ~/.config
```

如果你的配置文件在其他位置，也可以直接传入文件或目录路径：

```sh
node scripts/fix-desktop-model-config.mjs --write --model gpt-5.2 /path/to/desktop-app/config.json
```

## 源码层面的根因

该错误表示桌面端向后端发送请求时使用了当前后端不可用的模型名 `gpt-5.5`。后端返回 404 后，客户端没有优雅降级或提示用户切换模型，导致界面停留在重连/崩溃状态。

## 桌面端源码应继续修复的内容

配置替换能先解除本机崩溃，但桌面端源码仍应做两类防护：

1. **不要硬编码不可用模型名。** 将默认模型改为后端当前支持的稳定模型，或从服务端/配置动态读取可用模型列表。
2. **为 404 Model not found 增加容错。** 当后端返回模型不存在时，不应让 App 崩溃；应提示用户选择其他模型，并回退到默认可用模型。

示例逻辑：

```ts
const DEFAULT_MODEL = process.env.DEFAULT_MODEL ?? "gpt-5.2";

async function createResponse(input: string, model = DEFAULT_MODEL) {
  const response = await fetch("/backend-api/codex/responses", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, input }),
  });

  if (response.status === 404) {
    const body = await response.text();
    if (body.includes("Model not found")) {
      throw new Error(
        `当前模型不可用：${model}。请在设置中切换到可用模型，或更新默认模型配置。`,
      );
    }
  }

  if (!response.ok) {
    throw new Error(`请求失败：${response.status} ${response.statusText}`);
  }

  return response.json();
}
```

## 当前仓库状态

当前仓库中仍没有桌面 App 的源码。因此本次提交提供了一个可直接运行的本机配置修复工具，并记录后续需要应用到桌面端源码中的防崩溃处理。

我已在当前环境执行写入模式扫描常见配置目录：

```sh
node scripts/fix-desktop-model-config.mjs --write --model gpt-5.2 "$HOME/.config" "$HOME/Library/Application Support" "$HOME/AppData/Roaming"
```

结果显示当前容器的常见配置目录中没有发现 `gpt-5.5` 引用；如果你的桌面 App 配置在其他机器或其他路径，需要在那台机器上对实际配置路径运行同一条命令。若 App 使用 Electron 本地存储，工具也会处理 `.ldb`、`.log`、`.sqlite`、`.db` 等常见存储文件，并在写入前生成 `.bak`。
