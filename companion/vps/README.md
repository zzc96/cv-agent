# Ubuntu VPS 一键部署 Magpie（带 HTTPS 与跨域头）

在 Ubuntu 云服务器上用 Docker 运行 Magpie + Caddy，自动签发 Let's Encrypt HTTPS 证书并配置面向 `https://zzc96.github.io` 的 CORS 响应头。部署完成后，在浏览器打开 GitHub Pages 版 CV Agent 即可直接跳转管理 Magpie 插件（WorkBuddy、Trae 等）并直连调用模型，无需在本地电脑启动任何代理脚本。

## 前置条件
- Ubuntu 20.04 / 22.04 / 24.04 服务器（已开放云厂商安全组的 TCP `80` 和 `443` 端口）。
- 如果使用中国大陆境内云服务器且尚未完成域名备案，云厂商可能会拦截 80/443 端口的未备案域名流量；此时建议绑定已备案域名，或改用海外节点/本机运行。

## 一键部署步骤

登录你的 Ubuntu 服务器后执行：

```bash
git clone https://github.com/zzc96/cv-agent.git
cd cv-agent/companion/vps
chmod +x setup-ubuntu.sh
./setup-ubuntu.sh
```

脚本会自动完成：
1. 检查并安装 Docker Engine 与 Docker Compose 插件。
2. 自动检测公网 IP 并生成 `.env`（默认使用 `api.<ip>.nip.io` 和 `ui.<ip>.nip.io`，也可通过环境变量自定义）。
3. 启动 Magpie 与 Caddy 容器（仅暴露 80/443 端口，3425/3430 仅容器内网互通）。
4. 自动生成随机 `MAGPIE_WEB_KEY` 与名为 `cv-agent` 的 Gateway Key，并在终端打印需要填入 CV Agent 的三个地址。

## 自定义域名或切换备选免费域名

如果自有域名已解析到服务器 IP：

```bash
MAGPIE_API_DOMAIN=api.your-domain.com MAGPIE_UI_DOMAIN=ui.your-domain.com ./setup-ubuntu.sh
```

如果 `nip.io` 偶尔遇到 Let's Encrypt 频控，可切换为 `sslip.io`：

```bash
DNS_SUFFIX=sslip.io ./setup-ubuntu.sh
```

## 填入 CV Agent
1. 打开 [CV Agent](https://zzc96.github.io/cv-agent/)，点「模型配置」-> 选「Magpie 网关」。
2. 把脚本输出的 **Magpie Web 面板地址**、**API Base URL** 和 **API Key（Gateway Key）** 依次填入，并确保**关闭**「通过本地代理转发 LLM 请求」。
3. 点顶部「Magpie 面板」跳转到云端 Magpie 界面登录 WorkBuddy / Trae 插件，回到 CV Agent 点「拉取模型列表」即可直接选用模型。
