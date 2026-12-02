代码标记：reuse-refresh

环境：{"recordedAt":"2026-12-01T05:42:27.427Z","userAgent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36","hardwareConcurrency":16,"viewport":[1920,855],"mapViewport":[1920,855],"dpr":1,"cesium":"1.134.1","renderer":"ANGLE (AMD, AMD Radeon 780M Graphics (0x00001900) Direct3D11 vs_5_0 ps_5_0, D3D11)","visibility":"visible","measurement":"rAF/postRender CPU时间；不包含GPU完成时间。图标无独立Label，Label另作兼容阻塞验收。"}

| 后端 | 数量/分布/活动 | rAF中位/p95/p99 ms | render CPU p95 ms | 图标CPU p95 ms | pick中位/p95 ms | 回读/采样期回读 | >50ms帧 | 错误 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| strict-2d | 100/spread/refresh | 1000.90/1001.00/1001.00 | 109.30 | 91.10 | 0.30/0.70 | 802/500 | 4 | 帧样本不足 |
| strict-2d | 500/spread/refresh | 1000.90/1001.10/1001.10 | 602.90 | 496.00 | 1.30/1.80 | 4002/2500 | 4 | 帧样本不足 |
| strict-2d | 1000/spread/refresh | 2002.00/2002.00/2002.00 | 1382.20 | 991.20 | 2.60/2.60 | 5002/3000 | 2 | 帧样本不足 |

初始资源：{"entities":0,"registrations":0,"canvases":1,"preRenderListeners":0,"postRenderListeners":2,"morphStartListeners":1,"morphCompleteListeners":0,"entityListeners":0}

最终清理：{"entities":0,"registrations":0,"canvases":1,"preRenderListeners":0,"postRenderListeners":2,"morphStartListeners":1,"morphCompleteListeners":1,"entityListeners":0}

rAF间隔包含应用/浏览器调度；render CPU从验收preRender监听到postRender，未包含此前数据源更新和prepare；图标CPU为每平面每次draw。均不表示GPU完成时间。
本轮浏览器前台未获得可靠证明，部分记录受约1秒调度影响。无采集错误不等于性能达标；少于100个样本时p99尤其不稳定。容量结论与未完成项见PHASE3.md。
