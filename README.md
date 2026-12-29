# dayliydo — 每日一个小成品

每晚 21:00–07:00，Hermes 在此目录自主开发一个「可下线、可展示」的单功能小工具。

## 约定
- 每个项目一个独立文件夹（kebab-case 命名），内含自包含 `index.html`，双击即可离线打开运行。
- 纯 HTML/CSS/JS，零第三方库、零网络请求——保证离线可用、便于展示。
- 只解决一件小事；UI 干净现代、深色友好、响应式、可展示级。
- 可附 `README.md` 说明玩法。
- 不引入构建步骤（无 npm / 打包），打开即用。

## 目录索引
| 项目 | 文件夹 | 说明 |
|---|---|---|
| 番茄钟 · 专注计时 | [pomodoro](pomodoro/) | 圆形进度专注计时，自动切换休息 |
| 随机决策转盘 | [decision-wheel](decision-wheel/) | 自定义选项转盘，一键旋转定夺 |
| 本地便签 | [local-notes](local-notes/) | Markdown笔记，自动本地保存、实时预览 |
| 零宽密信 | [invisible-cipher](invisible-cipher/) | 零宽 Unicode 隐写，把密文藏进普通文字，可选密码 |
| 新标签页弹球 | [newtab-brick-breaker](newtab-brick-breaker/) | 新标签页空白画布弹球，游戏即页面本身 |
| 标题栏隐写游戏 | [titlerun-game](titlerun-game/) | 将文字注入标题栏，滚动解码，零宽字符隐写 |
| URL 隐写链接 | [url-stego-link](url-stego-link/) | 把秘密藏在 URL hash 中，生成可分享的隐写链接 |
| 同形字密写 | [glyph-cipher](glyph-cipher/) | 同形字替换隐写（西里尔/希腊字母替换拉丁字母，文本长度不变） |
| 星图共振 | [broadcast-constellation](broadcast-constellation/) | Broadcast Channel API 跨标签页实时同步星座，零服务器 |
| 跨标签粒子喷泉 | [broadcast-particle-fountain](broadcast-particle-fountain/) | 确定性事件溯源模拟：仅同步发射事件，各标签自运行物理引擎，零位置流量 |
| 神谕卡牌 | [oracle-deck](oracle-deck/) | TRPG 三级递进神谕判定，命运权重系统，自定义牌组 |
| 战斗回合追踪器 | [initiative-tracker](initiative-tracker/) | 圆形时间环 + 效果衰减 + 自动轮转 |
| 命运种子遭遇表 | [encounter-table](encounter-table/) | 确定性种子重放 + 抉择改变后续权重，命运码可分享复现 |
| 真相账本 | [truth-ledger](truth-ledger/) | 证词矩阵 + 严格多数约束，玩家裁定驱动矛盾热力，真相码可分享 |
| 不在场证明 | [alibi-grid](alibi-grid/) | 时间 × 地点的可达性约束传播：信错一句谎话，整行一起塌掉；凶手是被走廊挤出来的 |
| 圆桌证词 | [roundtable-testimony](roundtable-testimony/) | 六人圆桌座位排列约束题：六份供述句句为真但人人只见局部，生成器保证唯一解 |
| 像素地图生成器 | [pixel-map-generator](pixel-map-generator/) | 种子确定性 + 元胞自动机/距离场/递归回溯三种地形，导出 PNG/JSON |
| 共振沙盘 | [resonance-sandbox](resonance-sandbox/) | 双板模态叠加 + 沙粒各向异性耗散：克拉德尼板可验证模拟，显示场与势能场共用一张网格 |
| 神经雪 · 脉冲雪片 | [neural-snow](neural-snow/) | 扩散限制聚集（DLA）自己长雪晶：粒子从簇外随机游走碰到冰才粘，电势放电只当"天气" |
| 反应扩散 · 图灵斑图 | [reaction-diffusion](reaction-diffusion/) | Gray-Scott 反应扩散：f/k 双参数相变，鼠标涂种子，斑点/条纹/迷宫从局部规则涌现 |
| Langton 蚂蚁 · 规则涌现 | [langtons-ant](langtons-ant/) | Turmite 可编辑规则表，highway 自发涌现，规则编码可分享 |
| 流线仪 · 噪声场寻路 | [flow-field-ink](flow-field-ink/) | 周期性噪声流场 + 散度凭证：只在汇聚区落笔，源区断墨并被冲散，环面无缝 |
| 沙堆临界 · 自组织临界沙盘 | [sandpile-criticality](sandpile-criticality/) | BTW 沙堆：栈驱动崩塌 + 统计预热 + 单粒投放协议，崩塌规模分布长出教科书式幂律 |
| 同步相变 · 序参量 | [kuramoto-sync](kuramoto-sync/) | Kuramoto 振子：解析临界 Kc=2γ 可扫描验证，双峰簇同步 + 拓扑对比（纯环 vs 小世界） |
| 伊辛磁畴 · 居里相变 | [ising-domains](ising-domains/) | Metropolis 伊辛模型：最大连通磁畴占比作序参量，居里点崩塌，外场破缺，升/降温磁滞 |
| 渗流阈值 · 团簇贯通 | [percolation-threshold](percolation-threshold/) | 四连通团簇标记 + 位掩码触边判贯通：P_LR(p)=0.5 的交点落在 p_c，S 峰高 ∝ L^(γ/ν)，三尺寸曲线收敛 |
| OFC 地震 · 自组织临界 | [ofc-earthquake](ofc-earthquake/) | 二维 OFC 弹簧-块体模型：滑动清零规则长出局域级联，古腾堡-里特 b 值与加载速率无关，能量账目闭合 |
| 混沌之门 · 倍周期分岔 | [logistic-bifurcation](logistic-bifurcation/) | 分岔图 + 蛛网 + 李雅普诺夫指数；倍周期点现场求解，δ 实测逼近 4.6692，r∞ 可外推 |
| 双摆蝴蝶效应 | [double-pendulum](double-pendulum/) | 可见双摆分家 + 不可见影子摆 Benettin 重正化，现场实测最大 Lyapunov 指数（换 ε/τ/dt 不变） |
| 洛伦兹吸引子 · 分形维数 | [lorenz-attractor](lorenz-attractor/) | Benettin + QR 完整 Lyapunov 谱，Kaplan-Yorke D≈2.062（λ₁≈0.9056，λ₃≈−14.5723），指数和=散度，ρ=0.5 逆向检查 |
| 时间反演 · 气体倒放复原 | [time-reversal-gas](time-reversal-gas/) | 事件驱动精确积分 + 整体取反速度：e=1 12 秒后逐点位置差 7.0e-10、rms 2.1e-10；e<1 能量几乎不变仍不能复原（e=0.999 守 99.32% 却 rms 1.52），能量账目闭合到 1e-16 |
| 光 · 可算的折射 · 透镜成像 | [lens-lab](lens-lab/) | 薄透镜公式 1/f=1/a+1/b + 三条主光线独立构造；交点与公式像点逐比（192 组最大 4.10e-13 mm），a=f 退化与虚像反向延长线均单独分支 |
| 光 · 可算的折射 · 棱镜色散 | [prism-spectrometer](prism-spectrometer/) | 逐面斯涅尔 + 最小偏向解析式/20000 点扫描/n 反算三向核对（n 误差 2.22e-16）；Cauchy 逐波长折射成白光光带，蓝红 D 差 +1.57° |

|| 光 · 可算的折射 · 双缝到 N 缝 | [fresnel-interference](fresnel-interference/) | 孔掩模标量衍射积分（梯形权重、总权重=N·a 严格相等）与远场解析式同轴画图；L 0.05→100 m 连续可拖，形状差/峰位偏移/缺级三判据；N=1 与解析 sinc² 差 8.46e-5，L=20 m 差 4.85e-4，L=0.05 m 差 8.95e-1 |
| 声 · 可算的波 · 管道共振 | [pipe-resonance](pipe-resonance/) | 4 端部条件 + n 模式：f=m·v/(2L) 或 f=m·v/(4L)、v(20)=343.215、默认 171.607 Hz；Δx 零跨/互相关/FFT+投影三路互验（selftest 19/19、冒烟 31/31；24 组 worst 1.57e-6，3872 组 maxF 3097.8） |
| 声 · 可算的波 · 声腔/扩音器 | [resonator-cavity](resonator-cavity/) | Helmholtz f=(c/2π)√(A/(V·L_eff)) + 盒腔 f=(c/2)√((n/a)²+(m/b)²+(l/c)²)；RK4 脉冲响应 + FFT 峰 + 过零交叉三路测 f_H，m/C_eff lumped 核对，有效性判据（默认 f_H=189.1228，FFT−f_d=−0.00146 Hz；selftest 45/45、冒烟 33/33） |
| 声 · 可算的波 · 多普勒/波前计数 | [doppler-radar](doppler-radar/) | 延迟时刻几何：每道波前从发射点以 c 球面扩张、运动观测者截获；直达/掠过/回声三场景，波前计数与公式/过零/FFT/拍频四路核对，掠过频移过零 t=b/c，回声拍频反演速度并对照朴素近似（selftest 220/220、冒烟 60/60） |
| 电 · 可算的电路 · 一阶暂态 | [rc-step-lab](rc-step-lab/) | 闭式指数 vs 事件对齐 RK4，初斜率/半衰/标称三条独立测 τ，分段辛普森能量账目（电源做功 = 电阻耗散 + 储能变化）；方波稳态纹波与净电荷守恒、分压源节点方程 vs 戴维南等效（selftest 182/182、冒烟 53/53） |

---
生成与维护：Hermes 夜间定时任务（每天 21:00 / 00:00 / 04:00 各开发一件）。