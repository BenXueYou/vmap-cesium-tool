代码标记：baseline-clean-full

环境：{"recordedAt":"2026-12-01T05:21:03.042Z","userAgent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36","hardwareConcurrency":16,"viewport":[1920,855],"mapViewport":[1920,855],"dpr":1,"cesium":"1.134.1","renderer":"ANGLE (AMD, AMD Radeon 780M Graphics (0x00001900) Direct3D11 vs_5_0 ps_5_0, D3D11)","visibility":"visible","measurement":"rAF/postRender CPU时间；不包含GPU完成时间。图标无独立Label，Label另作兼容阻塞验收。"}

| 后端 | 数量/分布/活动 | rAF中位/p95/p99 ms | render CPU p95 ms | 图标CPU p95 ms | pick中位/p95 ms | 回读/采样期回读 | >50ms帧 | 错误 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| native | 100/spread/static | 33.40/33.50/33.50 | 2.60 | — | 19.10/169.70 | 0/0 | 1 | 无采集错误 |
| native | 100/spread/camera | 33.40/33.50/50.00 | 3.70 | — | 18.40/26.50 | 0/0 | 1 | 无采集错误 |
| native | 100/spread/position | 33.40/33.50/33.50 | 2.70 | — | 17.40/54.40 | 0/0 | 1 | 无采集错误 |
| native | 100/spread/refresh | 33.40/33.50/33.50 | 3.60 | — | 19.10/38.80 | 0/0 | 0 | 无采集错误 |
| native | 100/offscreen/static | 33.40/33.50/33.50 | 2.00 | — | 2.10/12.10 | 0/0 | 0 | 无采集错误 |
| native | 500/spread/static | 33.40/33.50/83.40 | 2.20 | — | 27.90/232.30 | 0/0 | 3 | 无采集错误 |
| native | 500/spread/camera | 33.40/33.50/50.10 | 2.90 | — | 24.40/51.60 | 0/0 | 2 | 无采集错误 |
| native | 500/spread/position | 33.40/33.50/33.60 | 4.70 | — | 22.70/167.00 | 0/0 | 1 | 无采集错误 |
| native | 500/spread/refresh | 1034.30/1034.40/1034.40 | 133.70 | — | 55.70/167.60 | 0/0 | 4 | 帧样本不足 |
| native | 500/offscreen/static | 33.40/33.50/33.50 | 2.70 | — | 2.60/15.70 | 0/0 | 0 | 无采集错误 |
| native | 1000/spread/static | 33.40/33.50/50.10 | 4.20 | — | 25.80/60.20 | 0/0 | 3 | 无采集错误 |
| native | 1000/spread/camera | 33.40/50.20/1034.30 | 9.70 | — | 26.40/61.00 | 0/0 | 5 | 无采集错误 |
| native | 1000/spread/position | 33.40/1034.30/1034.40 | 10.30 | — | 25.40/49.90 | 0/0 | 4 | 无采集错误 |
| native | 1000/spread/refresh | 1034.40/1084.30/1084.30 | 403.60 | — | 203.70/512.90 | 0/0 | 4 | 帧样本不足 |
| native | 1000/offscreen/static | 33.40/33.50/50.00 | 3.40 | — | 3.50/82.90 | 0/0 | 1 | 无采集错误 |
| native | 24/overlap/static | 1034.50/1084.40/1084.40 | 1.90 | — | 68.20/178.10 | 0/0 | 4 | 帧样本不足 |
| native | 100/overlap/static | 1034.30/1034.50/1034.50 | 2.90 | — | 247.80/265.80 | 0/0 | 4 | 帧样本不足 |
| native | 500/overlap/static | 2035.30/2035.50/2035.50 | 3.90 | — | 1194.90/1278.50 | 0/0 | 2 | 帧样本不足 |
| strict-2d | 100/spread/static | 33.40/50.10/116.70 | 11.00 | 1.60 | 0.30/0.60 | 102/0 | 6 | 无采集错误 |
| strict-2d | 100/spread/camera | 33.40/66.60/1034.20 | 17.80 | 2.10 | 0.40/0.80 | 102/0 | 7 | 无采集错误 |
| strict-2d | 100/spread/position | 33.40/100.10/1051.00 | 29.80 | 1.90 | 0.30/0.90 | 102/0 | 8 | 无采集错误 |
| strict-2d | 100/spread/refresh | 1034.50/1051.10/1051.10 | 327.90 | 315.50 | 0.40/0.50 | 702/400 | 3 | 帧样本不足 |
| strict-2d | 100/offscreen/static | 33.40/33.50/66.70 | 9.20 | 1.60 | 0.30/0.60 | 102/0 | 3 | 无采集错误 |
| strict-2d | 500/spread/static | 33.40/66.70/1034.40 | 20.10 | 8.60 | 1.50/2.30 | 502/0 | 5 | 无采集错误 |
| strict-2d | 500/spread/camera | 33.40/100.20/1468.10 | 70.20 | 10.90 | 1.60/1.80 | 502/0 | 10 | 无采集错误 |
| strict-2d | 500/spread/position | 33.40/100.10/1034.30 | 35.80 | 11.80 | 1.30/2.10 | 502/0 | 9 | 无采集错误 |
| strict-2d | 500/spread/refresh | 2035.20/2035.40/2035.40 | 2268.60 | 2145.30 | 1.50/2.00 | 2502/1500 | 2 | 帧样本不足 |
| strict-2d | 500/offscreen/static | 33.40/50.00/66.70 | 17.40 | 6.70 | 0.90/1.80 | 502/0 | 5 | 无采集错误 |
| strict-2d | 1000/spread/static | 1034.30/1034.40/1034.40 | 80.00 | 20.60 | 2.50/2.90 | 1002/0 | 2 | 帧样本不足 |
| strict-2d | 1000/spread/camera | 50.00/1034.40/1034.40 | 97.10 | 18.50 | 2.00/3.80 | 1002/0 | 3 | 帧样本不足 |
| strict-2d | 1000/spread/position | 50.10/1034.40/1034.40 | 75.90 | 19.50 | 2.30/3.00 | 1002/0 | 5 | 帧样本不足 |
| strict-2d | 1000/spread/refresh | —/—/— | 3719.70 | 3598.90 | 2.20/2.20 | 3002/1000 | 0 | 帧样本不足 |
| strict-2d | 1000/offscreen/static | 116.80/1034.50/1034.50 | 82.20 | 13.70 | 2.60/3.00 | 1002/0 | 3 | 帧样本不足 |
| strict-2d | 24/overlap/static | 33.40/50.10/1034.30 | 10.50 | 0.70 | 0.20/0.40 | 26/0 | 5 | 无采集错误 |
| strict-2d | 100/overlap/static | 33.40/50.00/133.40 | 11.80 | 2.00 | 0.40/0.80 | 102/0 | 4 | 无采集错误 |
| strict-2d | 500/overlap/static | 33.50/317.00/800.70 | 27.40 | 7.30 | 1.30/2.30 | 502/0 | 12 | 无采集错误 |

初始资源：{"entities":0,"registrations":0,"canvases":1,"preRenderListeners":0,"postRenderListeners":2,"morphStartListeners":1,"morphCompleteListeners":0,"entityListeners":0}

最终清理：{"entities":0,"registrations":0,"canvases":1,"preRenderListeners":0,"postRenderListeners":2,"morphStartListeners":1,"morphCompleteListeners":1,"entityListeners":0}

rAF间隔包含应用/浏览器调度；render CPU从验收preRender监听到postRender，未包含此前数据源更新和prepare；图标CPU为每平面每次draw。均不表示GPU完成时间。
本轮浏览器前台未获得可靠证明，部分记录受约1秒调度影响。无采集错误不等于性能达标；少于100个样本时p99尤其不稳定。容量结论与未完成项见PHASE3.md。
