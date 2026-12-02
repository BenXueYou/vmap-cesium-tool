代码标记：baseline-refresh-isolated

环境：{"recordedAt":"2026-12-01T05:20:06.737Z","userAgent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36","hardwareConcurrency":16,"viewport":[1920,855],"mapViewport":[1920,855],"dpr":1,"cesium":"1.134.1","renderer":"ANGLE (AMD, AMD Radeon 780M Graphics (0x00001900) Direct3D11 vs_5_0 ps_5_0, D3D11)","visibility":"visible","measurement":"rAF/postRender CPU时间；不包含GPU完成时间。图标无独立Label，Label另作兼容阻塞验收。"}

| 后端 | 数量/分布/活动 | rAF中位/p95/p99 ms | render CPU p95 ms | 图标CPU p95 ms | pick中位/p95 ms | 回读/采样期回读 | >50ms帧 | 错误 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| strict-2d | 100/spread/refresh | 33.40/1034.50/1034.50 | 286.90 | 279.60 | 0.30/1.00 | 802/400 | 3 | 无采集错误 |
| strict-2d | 500/spread/refresh | 2035.30/2035.40/2035.40 | 1673.20 | 1536.30 | 1.10/1.80 | 2502/1500 | 2 | 无采集错误 |
| strict-2d | 1000/spread/refresh | —/—/— | 3263.90 | 3138.30 | 2.80/2.80 | 3002/1000 | 0 | 无采集错误 |

初始资源：{"entities":0,"registrations":0,"canvases":1,"preRenderListeners":0,"postRenderListeners":2,"morphStartListeners":1,"morphCompleteListeners":0,"entityListeners":0}

最终清理：{"entities":0,"registrations":0,"canvases":1,"preRenderListeners":0,"postRenderListeners":2,"morphStartListeners":1,"morphCompleteListeners":1,"entityListeners":0}

rAF间隔包含应用/浏览器调度；render CPU从验收preRender监听到postRender，未包含此前数据源更新和prepare；图标CPU为每平面每次draw。均不表示GPU完成时间。
