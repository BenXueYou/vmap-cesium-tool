代码标记：final-white-fastpath

环境：{"recordedAt":"2026-12-01T05:36:04.298Z","userAgent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36","hardwareConcurrency":16,"viewport":[1920,855],"mapViewport":[1920,855],"dpr":1,"cesium":"1.134.1","renderer":"ANGLE (AMD, AMD Radeon 780M Graphics (0x00001900) Direct3D11 vs_5_0 ps_5_0, D3D11)","visibility":"visible","measurement":"rAF/postRender CPU时间；不包含GPU完成时间。图标无独立Label，Label另作兼容阻塞验收。"}

| 后端 | 数量/分布/活动 | rAF中位/p95/p99 ms | render CPU p95 ms | 图标CPU p95 ms | pick中位/p95 ms | 回读/采样期回读 | >50ms帧 | 错误 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| native | 100/spread/static | 33.40/200.10/650.90 | 4.10 | — | 16.90/38.30 | 0/0 | 14 | 无采集错误 |
| native | 100/spread/camera | 1001.00/1001.10/1001.10 | 12.80 | — | 36.60/58.90 | 0/0 | 4 | 帧样本不足 |
| native | 100/spread/position | 1000.90/1001.10/1001.10 | 11.20 | — | 39.20/61.50 | 0/0 | 4 | 帧样本不足 |
| native | 100/spread/refresh | 1000.90/1001.20/1001.20 | 16.10 | — | 47.50/70.00 | 0/0 | 4 | 帧样本不足 |
| native | 100/offscreen/static | 1001.00/1001.00/1001.00 | 10.80 | — | 2.40/10.10 | 0/0 | 4 | 帧样本不足 |
| native | 500/spread/static | 1000.90/1001.10/1001.10 | 15.80 | — | 40.90/75.30 | 0/0 | 4 | 帧样本不足 |
| native | 500/spread/camera | 1000.80/1001.20/1001.20 | 13.50 | — | 48.00/82.90 | 0/0 | 4 | 帧样本不足 |
| native | 500/spread/position | 1001.00/1001.10/1001.10 | 16.30 | — | 53.70/73.40 | 0/0 | 4 | 帧样本不足 |
| native | 500/spread/refresh | 1000.90/1051.10/1051.10 | 91.00 | — | 53.30/285.70 | 0/0 | 4 | 帧样本不足 |
| native | 500/offscreen/static | 33.40/266.80/784.30 | 3.30 | — | 2.80/19.90 | 0/0 | 12 | 无采集错误 |
| native | 1000/spread/static | 784.10/1001.00/1001.00 | 16.80 | — | 56.40/105.00 | 0/0 | 6 | 帧样本不足 |
| native | 1000/spread/camera | 1000.90/1001.00/1001.00 | 15.80 | — | 67.50/96.40 | 0/0 | 4 | 帧样本不足 |
| native | 1000/spread/position | 1001.00/1001.10/1001.10 | 13.40 | — | 45.80/51.30 | 0/0 | 4 | 帧样本不足 |
| native | 1000/spread/refresh | 1001.00/1084.40/1084.40 | 370.90 | — | 54.40/567.40 | 0/0 | 4 | 帧样本不足 |
| native | 1000/offscreen/static | 1001.00/1001.10/1001.10 | 100.50 | — | 4.10/67.00 | 0/0 | 4 | 帧样本不足 |
| native | 24/overlap/static | 1001.00/1001.10/1001.10 | 13.90 | — | 96.70/140.70 | 0/0 | 4 | 帧样本不足 |
| native | 100/overlap/static | 1000.90/1001.10/1001.10 | 13.00 | — | 236.60/278.40 | 0/0 | 4 | 帧样本不足 |
| native | 500/overlap/static | 1001.00/2002.10/2002.10 | 15.30 | — | 520.50/1045.70 | 0/0 | 3 | 帧样本不足 |
| strict-2d | 100/spread/static | 1001.00/1001.00/1001.00 | 62.20 | 2.20 | 0.30/0.90 | 102/0 | 4 | 帧样本不足 |
| strict-2d | 100/spread/camera | 1001.00/1001.00/1001.00 | 42.70 | 1.40 | 0.20/0.40 | 102/0 | 4 | 帧样本不足 |
| strict-2d | 100/spread/position | 1001.00/1001.10/1001.10 | 39.40 | 1.40 | 0.30/0.30 | 102/0 | 4 | 帧样本不足 |
| strict-2d | 100/spread/refresh | 1001.00/1001.00/1001.00 | 189.50 | 182.20 | 0.30/0.50 | 802/500 | 4 | 帧样本不足 |
| strict-2d | 100/offscreen/static | 33.40/300.20/1001.00 | 28.90 | 1.40 | 0.40/0.60 | 102/0 | 13 | 无采集错误 |
| strict-2d | 500/spread/static | 33.40/1034.20/1034.50 | 44.00 | 10.40 | 1.30/2.00 | 502/0 | 7 | 帧样本不足 |
| strict-2d | 500/spread/camera | 33.40/617.20/1034.50 | 35.00 | 10.20 | 1.30/1.90 | 502/0 | 11 | 无采集错误 |
| strict-2d | 500/spread/position | 1001.00/1001.10/1001.10 | 280.10 | 205.80 | 1.60/60.00 | 502/0 | 3 | 帧样本不足 |
| strict-2d | 500/spread/refresh | 1001.00/2001.90/2001.90 | 1341.00 | 1225.70 | 1.30/1.40 | 3502/2000 | 3 | 帧样本不足 |
| strict-2d | 500/offscreen/static | 1001.00/1001.10/1001.10 | 44.60 | 5.50 | 1.10/1.60 | 502/0 | 4 | 帧样本不足 |
| strict-2d | 1000/spread/static | 1000.90/1001.30/1001.30 | 58.20 | 16.70 | 2.40/2.80 | 1002/0 | 4 | 帧样本不足 |
| strict-2d | 1000/spread/camera | 1001.00/1001.10/1001.10 | 63.00 | 17.10 | 2.10/4.00 | 1002/0 | 4 | 帧样本不足 |
| strict-2d | 1000/spread/position | 1001.00/1001.10/1001.10 | 59.00 | 14.20 | 1.80/2.40 | 1002/0 | 4 | 帧样本不足 |
| strict-2d | 1000/spread/refresh | 2002.40/2002.40/2002.40 | 1838.30 | 1717.20 | 2.60/2.90 | 4002/2000 | 1 | 帧样本不足 |
| strict-2d | 1000/offscreen/static | 1001.00/1001.10/1001.10 | 48.50 | 9.40 | 1.70/2.70 | 1002/0 | 4 | 帧样本不足 |
| strict-2d | 24/overlap/static | 1000.90/1001.10/1001.10 | 39.60 | 0.50 | 0.20/0.30 | 26/0 | 4 | 帧样本不足 |
| strict-2d | 100/overlap/static | 1001.00/1001.10/1001.10 | 48.60 | 1.40 | 0.40/0.50 | 102/0 | 4 | 帧样本不足 |
| strict-2d | 500/overlap/static | 1000.90/1001.10/1001.10 | 51.80 | 7.10 | 1.60/2.20 | 502/0 | 4 | 帧样本不足 |

初始资源：{"entities":0,"registrations":0,"canvases":1,"preRenderListeners":0,"postRenderListeners":2,"morphStartListeners":1,"morphCompleteListeners":0,"entityListeners":0}

最终清理：{"entities":0,"registrations":0,"canvases":1,"preRenderListeners":0,"postRenderListeners":2,"morphStartListeners":1,"morphCompleteListeners":1,"entityListeners":0}

rAF间隔包含应用/浏览器调度；render CPU从验收preRender监听到postRender，未包含此前数据源更新和prepare；图标CPU为每平面每次draw。均不表示GPU完成时间。
本轮浏览器前台未获得可靠证明，部分记录受约1秒调度影响。无采集错误不等于性能达标；少于100个样本时p99尤其不稳定。容量结论与未完成项见PHASE3.md。
