"""
Cold Eye Screener (冷眼五星级股票筛选器)
=========================================
A Bursa Malaysia stock screener based on Cold Eye's (冷眼)
"Five-Star Stocks" framework from《三十年股票投资心得》.

Cold Eye Equation:  反向 + 成长 + 时间 = 财富
                    Contrarian + Growth + Time = Wealth
"""

__version__ = "0.2.0"
__author__ = "Cold Eye Screener Contributors"

from coldeye.screener import ColdEyeMetrics, evaluate, fetch_metrics, screen

__all__ = ["ColdEyeMetrics", "evaluate", "fetch_metrics", "screen", "__version__"]
