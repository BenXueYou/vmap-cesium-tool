代码标记：resumed-visible-paired-30s

环境：{"recordedAt":"2026-12-01T06:04:32.421Z","userAgent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36","hardwareConcurrency":16,"viewport":[654,893],"mapViewport":[654,893],"dpr":1,"cesium":"1.134.1","renderer":"ANGLE (AMD, AMD Radeon 780M Graphics (0x00001900) Direct3D11 vs_5_0 ps_5_0, D3D11)","visibility":"visible","focused":true,"measurement":"rAF/postRender CPU时间；不包含GPU完成时间。图标无独立Label，Label另作兼容阻塞验收。"}

| 后端/图片路径 | 数量/分布/活动 | rAF中位/p95/p99/max ms (n) | render CPU p95 ms | 图标CPU p95/max ms | 重建图片draw中位/p95/max ms (n) | pick中位/p95 ms | 回读/采样期回读 | 采样期context分配 | >50ms帧 | 采集状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| strict-2d/baseline | 100/spread/refresh | 16.70/16.80/283.70/850.80 (1314) | 6.10 | 1.30/847.50 | 277.50/417.80/847.50 (30) | 0.20/0.40 | 3502/3000 | {"2d":6000} | 33 | 无采集错误；全程采样聚焦；清理稳定 |
| strict-2d/current | 100/spread/refresh | 16.70/16.80/116.80/333.70 (1566) | 5.30 | 1.30/329.30 | 112.30/290.80/329.30 (29) | 0.20/0.40 | 3402/2900 | {"2d":2900} | 34 | 无采集错误；全程采样聚焦；清理稳定 |
| strict-2d/baseline | 500/spread/refresh | 116.70/1901.90/2319.00/2319.00 (39) | 1877.60 | 1679.40/2292.60 | 1512.10/2292.60/2292.60 (17) | 0.80/2.80 | 10502/8500 | {"2d":17000} | 29 | 帧样本少，尾分位不稳定；曾失焦；清理稳定 |
| strict-2d/current | 500/spread/refresh | 16.70/767.50/1217.90/1334.60 (242) | 742.50 | 447.50/1305.60 | 708.50/1198.10/1305.60 (28) | 0.90/1.30 | 16002/14000 | {"2d":14000} | 62 | 无采集错误；全程采样聚焦；清理稳定 |
| strict-2d/baseline | 1000/spread/refresh | 3069.70/4871.50/4871.50/4871.50 (8) | 4382.00 | 3908.90/3908.90 | 2800.70/3908.90/3908.90 (9) | 2.20/2.60 | 11002/9000 | {"2d":18000} | 8 | 帧样本少，尾分位不稳定；全程采样聚焦；清理稳定 |
| strict-2d/current | 1000/spread/refresh | 1901.90/3119.70/3119.70/3119.70 (15) | 3128.50 | 1980.50/2574.80 | 1442.90/2574.80/2574.80 (16) | 1.90/3.70 | 18002/16000 | {"2d":16000} | 15 | 帧样本少，尾分位不稳定；全程采样聚焦；清理稳定 |

初始资源：{"entities":0,"registrations":0,"canvases":1,"preRenderListeners":0,"postRenderListeners":2,"morphStartListeners":1,"morphCompleteListeners":0,"entityListeners":0}

最终清理：{"entities":0,"registrations":0,"canvases":1,"preRenderListeners":0,"postRenderListeners":2,"morphStartListeners":1,"morphCompleteListeners":0,"entityListeners":0}

rAF间隔包含应用/浏览器调度；render CPU从验收preRender监听到postRender，未包含此前数据源更新和prepare；图标CPU为每平面每次draw。均不表示GPU完成时间。
重建图片draw仅统计draw期间发生getImageData回读的平面调用；空值表示未采集或无回读，不表示零成本。context为采样期观察到的不同上下文累计数，不是存活资源或显存。
rAF只统计窗口内完整相邻回调间隔；跨采样终点的最后长帧可能未进入rAF数组，可结合draw峰值和实际运行时长判断。焦点以每帧采样及事件记录为据。无采集错误不等于性能达标；少于100个样本时p99尤其不稳定。
本文件已记录焦点/可见性；失焦组单独标记，不能与全程聚焦样本直接混算。容量结论与未完成项见PHASE3.md。
