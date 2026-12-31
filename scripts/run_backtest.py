# -*- coding: utf-8 -*-
import sys
import subprocess
import time
import warnings
import os
import io
import json
import argparse
from datetime import datetime, timedelta
from dateutil.relativedelta import relativedelta
from math import ceil, sqrt, floor
from itertools import combinations

# CLI-argumenter (parses tidlig slik at --help og headless CI fungerer uten nedlasting)
def _parse_cli_args():
    parser = argparse.ArgumentParser(description="Raptor QS / Smartly TAA backtest og JSON-eksport.")
    parser.add_argument("--output", default="data/raptor_qs_backtest_data.json", help="Sti til JSON-output")
    parser.add_argument("--no-plot", action="store_true", help="Deaktiver matplotlib-vindu (brukes automatisk i CI)")
    parser.add_argument("--no-js", action="store_true", help="Ikke skriv .js-kopi ved siden av JSON-filen")
    args, _ = parser.parse_known_args()
    return args

CLI_ARGS = _parse_cli_args()
NO_PLOT = bool(CLI_ARGS.no_plot or os.environ.get("CI"))

# Skjul advarsler fra Pandas / yfinance
warnings.filterwarnings("ignore")
warnings.simplefilter(action='ignore', category=FutureWarning)
warnings.simplefilter(action='ignore', category=UserWarning)

# ==============================================================================
# 1. AUTOMATISK REPARASJON AV YFINANCE
# ==============================================================================
def fiks_yfinance():
    try:
        import yfinance as yf
        if yf.__version__ == "0.2.38" or yf.__version__.startswith("0.2."):
            pass  # Kjører normalt
    except ImportError:
        subprocess.check_call([sys.executable, "-m", "pip", "install", "yfinance", "requests", "pandas", "matplotlib", "xlrd"])

fiks_yfinance()

import pandas as pd
import numpy as np
import yfinance as yf
import requests
import matplotlib
if NO_PLOT:
    matplotlib.use('Agg')
import matplotlib.pyplot as plt
import matplotlib.colors as mcolors
import matplotlib.gridspec as gridspec

print(f"Starter backtest. Bruker yfinance versjon: {yf.__version__}")

start_date = "1970-01-01" 
end_date = datetime.today().strftime('%Y-%m-%d')
cash_proxy = 'SHV'
benchmark_ticker = 'SPY'
TRANSACTION_COST_PCT = 0.10

BASE_FINAL_N_ASSETS = 3
BASE_MOMENTUM_MONTHS_LOOKBACK = 6
BASE_CORR_DAYS_LOOKBACK = 90
final_n_assets = BASE_FINAL_N_ASSETS
momentum_months_lookback = BASE_MOMENTUM_MONTHS_LOOKBACK
corr_days_lookback = BASE_CORR_DAYS_LOOKBACK

# --- UNIVERSER ---
O3_UNIVERSE = ['SPY', 'QQQ', 'VNQ', 'REM', 'IEF', 'TLT', 'TIP', 'VGK', 'EWJ', 'SCZ', 'EEM', 'RWX', 'BWX', 'PDBC', 'GLD']
BAA_CANARY = ['SPY', 'EFA', 'EEM', 'AGG']
BAA_OFFENSIVE_AGGRESSIVE = ['SPY', 'QQQ', 'IWM', 'VGK', 'EWJ', 'EEM', 'VNQ', 'DBC', 'GLD', 'TLT', 'HYG', 'LQD']
BAA_DEFENSIVE = ['TIP', 'PDBC', 'SHV', 'IEF', 'TLT', 'LQD', 'AGG']
COMBINED_OFFENSIVE_UNIVERSE = ['SPY', 'QQQ', 'IWM', 'VGK', 'EWJ', 'EEM', 'VNQ', 'DBC', 'GLD', 'TLT', 'HYG', 'LQD']
COMBINED_DEFENSIVE_UNIVERSE = BAA_DEFENSIVE
DGA_RISK_ON_ASSETS = ['QQQ', 'SCHD']
DGA_RISK_OFF_ASSETS = ['SHV', 'TLT', 'PDBC']
DGA_TIP_ASSET = 'TIP'
DGA_YIELD_10Y, DGA_YIELD_3M = '^TNX', '^IRX'
ADM_EQUITY_ASSETS = ['SPY', 'SCZ']
ADM_BOND_ASSETS = ['TLT', 'SHV']
HAA_OFFENSIVE_UNIVERSE = ['SPY', 'IWM', 'EFA', 'EEM', 'VNQ', 'PDBC', 'IEF', 'TLT']
HAA_CANARY_ASSET = 'TIP'
HAA_DEFENSIVE_ASSETS = ['IEF', 'SHV']
GTAA_UNIVERSE = ['IWD', 'SPY', 'IWN', 'IWM', 'EFA', 'EEM', 'IEF', 'BWX', 'LQD', 'TLT', 'DBC', 'GLD', 'VNQ']
PAPA_BEAR_UNIVERSE = GTAA_UNIVERSE
EAA_UNIVERSE = [
    'SPY', 'EFA', 'EEM', 'EWJ', 'QQQ', 'TLT', 'HYG', 'LQD', 'IEF', 'TIP', 'BWX',
    'IWM', 'SCZ', 'GLD', 'PDBC', 'XLE', 'XLU', 'XLK', 'XLB', 'XLP', 'XLY', 'XLI',
    'XLV', 'XLF', 'XLRE', 'IWD', 'MTUM', 'IWN', 'VNQ', 'REM', 'VGK', 'RWX'
]
EAA_CASH_PROXY = 'TLT'

# David Varadi - The Inflation Compass Model univers
INFLATION_COMPASS_ASSETS = ['XLE', 'XLK', 'XLU', 'XLP', 'IEF', 'XLI', 'XLF', 'XLB', 'XLV', 'SPY']

# --- KOMPLETTE FOND-/ETF-NAVN ---
ASSET_NAMES = {
    'SPY': 'SPDR S&P 500 ETF Trust',
    'QQQ': 'Invesco QQQ Trust',
    'IWM': 'iShares Russell 2000 ETF',
    'IWD': 'iShares Russell 1000 Value ETF',
    'IWN': 'iShares Russell 2000 Value ETF',
    'IVE': 'iShares S&P 500 Value ETF',
    'MTUM': 'iShares MSCI USA Momentum Factor ETF',
    'SCHD': 'Schwab U.S. Dividend Equity ETF',
    'EFA': 'iShares MSCI EAFE ETF',
    'VGK': 'Vanguard FTSE Europe ETF',
    'EWJ': 'iShares MSCI Japan ETF',
    'SCZ': 'iShares MSCI EAFE Small-Cap ETF',
    'EEM': 'iShares MSCI Emerging Markets ETF',
    'VNQ': 'Vanguard Real Estate ETF',
    'IYR': 'iShares U.S. Real Estate ETF',
    'REM': 'iShares Mortgage Real Estate ETF',
    'RWX': 'SPDR Dow Jones Intl. Real Estate ETF',
    'XLRE': 'Real Estate Select Sector SPDR Fund',
    'XLE': 'Energy Select Sector SPDR Fund',
    'XLK': 'Technology Select Sector SPDR Fund',
    'XLU': 'Utilities Select Sector SPDR Fund',
    'XLP': 'Consumer Staples Select Sector SPDR Fund',
    'XLY': 'Consumer Discretionary Select Sector SPDR Fund',
    'XLI': 'Industrial Select Sector SPDR Fund',
    'XLF': 'Financial Select Sector SPDR Fund',
    'XLB': 'Materials Select Sector SPDR Fund',
    'XLV': 'Health Care Select Sector SPDR Fund',
    'AGG': 'iShares Core U.S. Aggregate Bond ETF',
    'LQD': 'iShares iBoxx $ IG Corporate Bond ETF',
    'HYG': 'iShares iBoxx $ High Yield Corporate Bond ETF',
    'TLT': 'iShares 20+ Year Treasury Bond ETF',
    'IEF': 'iShares 7-10 Year Treasury Bond ETF',
    'TIP': 'iShares TIPS Bond ETF',
    'BWX': 'SPDR Bloomberg Intl. Treasury Bond ETF',
    'SHV': 'iShares Short Treasury Bond ETF',
    'SHY': 'iShares 1-3 Year Treasury Bond ETF',
    'BIL': 'SPDR Bloomberg 1-3 Month T-Bill ETF',
    'SGOV': 'iShares 0-3 Month Treasury Bond ETF',
    'GLD': 'SPDR Gold Shares',
    'DBC': 'Invesco DB Commodity Index Fund',
    'PDBC': 'Invesco Optimum Yield Diversified Commodity ETF',
    'VFINX': 'Vanguard 500 Index Fund',
    'FOCPX': 'Fidelity OTC Portfolio',
    'NAESX': 'Vanguard Small-Cap Index Fund',
    'VIVAX': 'Vanguard Value Index Fund',
    'PRITX': 'T. Rowe Price Intl. Stock Fund',
    'PRMSX': 'T. Rowe Price Emerging Markets Fund',
    'VBMFX': 'Vanguard Total Bond Market Fund',
    'VWESX': 'Vanguard Long-Term Investment-Grade Fund',
    'VWEHX': 'Vanguard High-Yield Corporate Fund',
    'VUSTX': 'Vanguard Long-Term Treasury Fund',
    'VFITX': 'Vanguard Intermediate-Term Treasury Fund',
    'VFISX': 'Vanguard Short-Term Treasury Fund',
    'VIPSX': 'Vanguard Inflation-Protected Securities Fund',
    'VGSIX': 'Vanguard Real Estate Index Fund',
    'CSRSX': 'Cohen & Steers Realty Shares',
    'FKRCX': 'Franklin Gold & Precious Metals Fund',
    'PRNEX': 'T. Rowe Price New Era Fund',
    'VGENX': 'Vanguard Energy Fund',
    'FKUTX': 'Franklin Utilities Fund',
    'VGHCX': 'Vanguard Health Care Fund',
    'BEPEX': 'BrandywineGLOBAL Intl. Bond Fund',
    'VEIEX': 'Vanguard Emerging Markets Stock Index',
    'GOLDX': 'Gold Proxy',
    'PCRAX': 'PIMCO CommodityRealReturn Fund',
    'NDX': 'Nasdaq-100 Index',
    'CASH': 'Kontanter',
}

# --- PROXY-MAP ---
proxy_map = {
    'SPY': 'VFINX', 'QQQ': 'FOCPX', 'IWM': 'NAESX', 'SCHD': 'VIVAX',
    'EFA': 'PRITX', 'VGK': 'PRITX', 'EWJ': 'PRITX', 'SCZ': 'PRITX', 'EEM': 'PRMSX', 'RWX': 'PRITX',
    'AGG': 'VBMFX', 'LQD': 'VWESX', 'HYG': 'VWEHX', 'TLT': 'VUSTX', 'IEF': 'VFITX',
    'BIL': 'VFISX', 'SHY': 'VFISX', 'SHV': 'VFISX', 'TIP': 'VIPSX',
    'VNQ': 'VGSIX', 'IYR': 'VGSIX', 'REM': 'VGSIX', 'GLD': 'FKRCX', 'PDBC': 'PRNEX', 'DBC': 'PRNEX',
    'IWD': 'VIVAX', 'MTUM': 'VFINX', 'IWN': 'NAESX', 'IVE': 'VIVAX',
    'XLE': 'VGENX', 'XLU': 'FKUTX', 'XLK': 'FOCPX', 'XLB': 'PRNEX', 'XLP': 'VFINX', 'XLY': 'VFINX',
    'XLI': 'VFINX', 'XLV': 'VGHCX', 'XLF': 'VFINX', 'XLRE': 'VGSIX',
    'VIVAX': 'VFINX', 'PRMSX': 'PRITX', 'VIPSX': 'VFITX', 'VGSIX': 'CSRSX',
    'VUSTX': 'VBMFX', 'VFITX': 'VBMFX', 'VFISX': 'VBMFX', 'VBMFX': 'VWESX',
    'VWESX': None, 'VFINX': None, 'FOCPX': 'VFINX', 'NAESX': 'VFINX', 'PRITX': 'VFINX',
    'VWEHX': 'VWESX', 'FKRCX': None, 'PRNEX': 'VGENX', 'CSRSX': 'VFINX', 'VGENX': 'VFINX',
    'FKUTX': None, 'VGHCX': 'VFINX', 'BWX': 'BEPEX', 'BEPEX': 'VBMFX', 'REM': 'VGSIX'
}

all_needed_assets = set(O3_UNIVERSE)|set(BAA_CANARY)|set(BAA_OFFENSIVE_AGGRESSIVE)|set(COMBINED_OFFENSIVE_UNIVERSE)| \
                    set(BAA_DEFENSIVE)|set(DGA_RISK_ON_ASSETS)|set(DGA_RISK_OFF_ASSETS)|{DGA_TIP_ASSET}|set(ADM_EQUITY_ASSETS)| \
                    set(ADM_BOND_ASSETS)|set(HAA_OFFENSIVE_UNIVERSE)|{HAA_CANARY_ASSET}|set(HAA_DEFENSIVE_ASSETS)| \
                    set(GTAA_UNIVERSE)|set(PAPA_BEAR_UNIVERSE)|set(EAA_UNIVERSE)|set(INFLATION_COMPASS_ASSETS)| \
                    {benchmark_ticker, cash_proxy, EAA_CASH_PROXY}

yield_tickers = {DGA_YIELD_10Y, DGA_YIELD_3M}
needed_tickers_etf = all_needed_assets | set(proxy_map.values()) - {None}
needed_tickers_etf.add('IVE')
all_tickers_etf = sorted(list(needed_tickers_etf))
all_tickers_yield = sorted(list(yield_tickers))

def get_shiller_data():
    print("Henter historiske S&P 500 data fra Robert Shiller...")
    try:
        url = "http://www.econ.yale.edu/~shiller/data/ie_data.xls"
        r = requests.get(url, allow_redirects=True, timeout=15)
        r.raise_for_status()
        xls = pd.ExcelFile(io.BytesIO(r.content))
        sheet_name = 'Data' if 'Data' in xls.sheet_names else [s for s in xls.sheet_names if 'data' in s.lower()][0]
        data = pd.read_excel(io.BytesIO(r.content), sheet_name=sheet_name, header=7, engine='xlrd')
        data = data[['Date', 'P', 'D']].dropna(subset=['Date'])
        data = data[data['Date'].apply(lambda x: isinstance(x, (float, int)))]
        
        def convert_shiller_date(d):
            year, month = int(d), int(round((d - int(d)) * 100))
            if month == 13: month = 12
            return datetime(year, month, 1) + relativedelta(months=1) - timedelta(days=1)
            
        data['Date'] = data['Date'].apply(convert_shiller_date)
        data.set_index('Date', inplace=True)
        data.rename(columns={'P': 'SP500_Price', 'D': 'SP500_Dividend'}, inplace=True)
        data['SP500_Dividend_Yield'] = (data['SP500_Dividend'] / data['SP500_Price']).shift(1)
        return data.resample('BME').last().ffill().infer_objects()
    except Exception as e:
        print(f"Kunne ikke hente Shiller-data. Feil: {e}")
        return None

def get_fred_series(series_id, label):
    print(f"Henter {label} fra Federal Reserve (FRED)...")
    try:
        url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}"
        r = requests.get(url, timeout=15)
        r.raise_for_status()
        df = pd.read_csv(io.StringIO(r.text))
        date_col = df.columns[0]
        df[date_col] = pd.to_datetime(df[date_col])
        df.set_index(date_col, inplace=True)
        df[series_id] = pd.to_numeric(df[series_id], errors='coerce')
        s = df[series_id].dropna()
        print(f" -> Lastet {len(s)} observasjoner for {series_id} ({s.index[0].strftime('%Y-%m-%d')} til {s.index[-1].strftime('%Y-%m-%d')}).")
        return s
    except Exception as e:
        print(f"Advarsel: Kunne ikke hente {series_id} fra FRED ({e}). Bruker fallback.")
        return pd.Series(dtype=float)

def last_ned_data_samlet(tickers, start, end, is_yield=False):
    data_type = "Rente" if is_yield else "ETF/Fond"
    print(f"Henter data for {len(tickers)} {data_type}-tickers...")
    
    try:
        data_raw = yf.download(tickers, start=start, end=end, progress=False, ignore_tz=True, auto_adjust=False)
        if data_raw.empty:
            print(f"KRITISK FEIL: Fikk ingen data for {data_type}.")
            sys.exit(1)
            
        if 'Adj Close' in data_raw and not data_raw['Adj Close'].dropna(how='all', axis=1).empty:
            df = data_raw['Adj Close']
        elif 'Close' in data_raw:
            df = data_raw['Close']
        else:
            print(f"Feil: Fant verken 'Adj Close' eller 'Close' i dataene.")
            sys.exit(1)
            
        if isinstance(df, pd.Series):
            df = df.to_frame(name=tickers[0])
            
        return df
    except Exception as e:
        print(f"KRITISK FEIL under nedlasting av {data_type}: {e}")
        sys.exit(1)

global_adj_close_daily = last_ned_data_samlet(all_tickers_etf, start_date, end_date).ffill()
global_daily_yields = last_ned_data_samlet(all_tickers_yield, start_date, end_date, is_yield=True).ffill()
global_daily_returns = global_adj_close_daily.pct_change().fillna(0)
global_adj_close_monthly = global_adj_close_daily.resample('BME').last()
global_monthly_yields = global_daily_yields.resample('BME').last()
global_shiller_data = get_shiller_data()
global_t5yie_daily = get_fred_series('T5YIE', '5-års breakeven-inflasjon (T5YIE)')
global_expinf5yr_monthly = get_fred_series('EXPINF5YR', 'Cleveland Fed 5-års inflasjonsforventning (EXPINF5YR)')

# ==============================================================================
#                      HJELPEFUNKSJONER
# ==============================================================================
def get_asset_series_recursive(asset, target_date, monthly_prices, daily_prices, daily_returns, required_monthly_hist, required_daily_hist=0):
    current_asset = asset
    while current_asset is not None:
        if current_asset in monthly_prices.columns and not monthly_prices[current_asset].loc[:target_date].dropna().empty:
            if current_asset in daily_prices.columns and not daily_prices[current_asset].loc[:target_date].dropna().empty:
                m_ts = monthly_prices[current_asset].loc[:target_date].dropna()
                d_check = daily_prices[current_asset].loc[:target_date].dropna()
                if len(m_ts) >= required_monthly_hist and len(d_check) >= required_daily_hist:
                    return m_ts, daily_returns.get(current_asset, pd.Series(dtype=float)).loc[:target_date].dropna()
        current_asset = proxy_map.get(current_asset)
    return None, None

def get_daily_prices_recursive(asset, target_date, min_days=0):
    curr = asset
    while curr is not None:
        if curr in global_adj_close_daily.columns:
            s = global_adj_close_daily[curr].loc[:target_date].dropna()
            if len(s) >= min_days:
                return s
        curr = proxy_map.get(curr)
    return pd.Series(dtype=float)

def get_daily_returns_recursive(asset, target_date, min_days=60):
    prices = get_daily_prices_recursive(asset, target_date, min_days=min_days + 1)
    if len(prices) >= min_days + 1:
        return prices.pct_change().dropna()
    return pd.Series(dtype=float)

def calculate_total_return(prices_series, lookback_periods):
    if prices_series is None or len(prices_series.dropna()) <= lookback_periods:
        return np.nan
    if pd.notna(prices_series.iloc[-1]) and pd.notna(prices_series.iloc[-1 - lookback_periods]) and prices_series.iloc[-1 - lookback_periods] != 0:
        return (prices_series.iloc[-1] / prices_series.iloc[-1 - lookback_periods]) - 1
    return np.nan

def calculate_average_momentum(prices_series, lookbacks):
    returns = [calculate_total_return(prices_series, lb) for lb in lookbacks]
    if all(pd.isna(r) for r in returns): return np.nan
    return np.nanmean(returns)

def calculate_13612w_momentum(prices_series):
    required_points = 13
    if prices_series is None: return np.nan
    valid_prices = prices_series.dropna()
    if len(valid_prices) < required_points: return np.nan
    p = valid_prices.iloc[-required_points:]
    try:
        mom1 = (p.iloc[-1] / p.iloc[-2] - 1)
        mom3 = (p.iloc[-1] / p.iloc[-4] - 1)
        mom6 = (p.iloc[-1] / p.iloc[-7] - 1)
        mom12 = (p.iloc[-1] / p.iloc[-13] - 1)
        return 12 * mom1 + 4 * mom3 + 2 * mom6 + 1 * mom12
    except (IndexError, ZeroDivisionError):
        return np.nan

def calculate_relative_momentum_sma(prices_series):
    required_points = 12
    if prices_series is None: return np.nan
    valid_prices = prices_series.dropna()
    if len(valid_prices) < required_points: return np.nan
    p0 = valid_prices.iloc[-1]
    avg_12m = valid_prices.iloc[-12:].mean() 
    return p0 / avg_12m - 1 if pd.notna(avg_12m) and avg_12m != 0 else np.nan

def check_canary_signal_baa(decision_date, debug_log):
    failing_asset = None
    for asset in BAA_CANARY:
        monthly_ts, _ = get_asset_series_recursive(asset, decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 13)
        if monthly_ts is None:
            return False, f"{asset} (mangler data)", debug_log
        score = calculate_13612w_momentum(monthly_ts)
        if pd.isna(score) or score <= 0:
            failing_asset = f"{asset} (score: {score:.2f})"
            return False, failing_asset, debug_log
    return True, None, debug_log

def run_optimum3_selection(universe_to_scan, decision_date, debug_log):
    top_n_momentum = ceil(len(universe_to_scan) / 2)
    momentum_scores, daily_returns_for_corr = {}, {}
    for asset in universe_to_scan:
        required_hist = max(momentum_months_lookback + 1, 11)
        monthly_ts, daily_ret_ts = get_asset_series_recursive(asset, decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, required_hist, corr_days_lookback)
        if monthly_ts is not None and daily_ret_ts is not None and len(monthly_ts.dropna()) >= 11:
            sma10 = monthly_ts.rolling(window=10).mean().iloc[-1]
            if pd.notna(sma10) and monthly_ts.iloc[-1] > sma10:
                relative_momentum = calculate_total_return(monthly_ts, momentum_months_lookback)
                if pd.notna(relative_momentum):
                    momentum_scores[asset] = relative_momentum
                    daily_returns_for_corr[asset] = daily_ret_ts.iloc[-corr_days_lookback:]
    
    top_momentum_assets = [asset for asset, _ in sorted(momentum_scores.items(), key=lambda item: item[1], reverse=True)[:top_n_momentum]]
    if len(top_momentum_assets) < final_n_assets: return {cash_proxy: 1.0}, debug_log

    relevant_returns = pd.DataFrame({asset: daily_returns_for_corr.get(asset) for asset in top_momentum_assets}).dropna(axis=1, thresh=corr_days_lookback * 0.9)
    assets_for_corr = relevant_returns.columns.tolist()
    if len(assets_for_corr) < final_n_assets: return {cash_proxy: 1.0}, debug_log

    corr_matrix = relevant_returns.corr()
    min_avg_corr, best_combo = float('inf'), None
    for combo in combinations(assets_for_corr, final_n_assets):
        try:
            corrs = [corr_matrix.loc[combo[i], combo[j]] for i, j in combinations(range(final_n_assets), 2)]
            if any(pd.isna(c) for c in corrs): continue
            avg_corr = sum(corrs) / len(corrs)
            if avg_corr < min_avg_corr: min_avg_corr, best_combo = avg_corr, combo
        except KeyError: continue
    
    return {asset: 1.0 / final_n_assets for asset in best_combo} if best_combo else {cash_proxy: 1.0}, debug_log

# ==============================================================================
#                      HOVEDFUNKSJON FOR BACKTESTING
# ==============================================================================
def run_backtest(strategy_name, strategy_mode, silent=False):
    required_history_months = 16

    if not silent: print(f"Kjører backtest for: '{strategy_name}'...")

    first_valid_month_idx = -1
    for i in range(required_history_months, len(global_adj_close_monthly)):
        if not global_adj_close_daily.loc[:global_adj_close_monthly.index[i]].empty and global_adj_close_daily.loc[:global_adj_close_monthly.index[i]].shape[0] >= corr_days_lookback:
            first_valid_month_idx = i; break
    if first_valid_month_idx == -1:
        if not silent: print(f"Ikke nok historiske data for '{strategy_name}'."); return None

    portfolio_history = pd.Series({global_adj_close_monthly.index[first_valid_month_idx]: 10000.0}, dtype=float)
    weights_history = {}

    for i in range(first_valid_month_idx, len(global_adj_close_monthly)):
        current_decision_date = global_adj_close_monthly.index[i]
        target_weights = {}

        # -------------------------------------------------------------
        # STRATEGI 1: VARADI'S INFLATION COMPASS MODEL
        # -------------------------------------------------------------
        if 'InflationCompass' in strategy_mode:
            # 1. Vekst-akse: SPY vs 200-dagers SMA
            spy_daily = get_daily_prices_recursive('SPY', current_decision_date, min_days=200)
            growth_up = False
            if len(spy_daily) >= 200:
                growth_up = spy_daily.iloc[-1] > spy_daily.tail(200).mean()

            # 2. Inflasjons-akse: T5YIE + Sektor-ratio
            sector_ratio_positive = False
            needed_sectors = ['XLE', 'XLI', 'XLF', 'XLB', 'XLU', 'XLV', 'XLP']
            sec_returns = {}
            for s_tick in needed_sectors:
                sr = get_daily_returns_recursive(s_tick, current_decision_date, min_days=60)
                if len(sr) >= 60:
                    sec_returns[s_tick] = sr.iloc[-60:]
            
            if len(sec_returns) == 7:
                df_sec = pd.DataFrame(sec_returns).dropna()
                if len(df_sec) >= 55:
                    pos_b = 0.5 * df_sec['XLE'] + (1/6) * df_sec['XLI'] + (1/6) * df_sec['XLF'] + (1/6) * df_sec['XLB']
                    neg_b = (1/3) * df_sec['XLU'] + (1/3) * df_sec['XLV'] + (1/3) * df_sec['XLP']
                    cum_ratio = (1 + pos_b).cumprod() / (1 + neg_b).cumprod()
                    
                    y = cum_ratio.values
                    x = np.arange(len(y))
                    if len(y) >= 2 and not np.allclose(y, y[0]):
                        slope = np.polyfit(x, y, 1)[0]
                    else:
                        slope = 0.0
                    sector_ratio_positive = (slope > 0)

            t5yie_slice = global_t5yie_daily.loc[:current_decision_date].dropna()
            if len(t5yie_slice) >= 61:
                level_ok = (t5yie_slice.iloc[-1] > 2.0)
                breakeven_mom = (t5yie_slice.iloc[-1] > t5yie_slice.iloc[-61])
                inflation_on = level_ok and (breakeven_mom or sector_ratio_positive)
            else:
                # Før 2003: Bruk Cleveland Fed EXPINF5YR som proxy for T5YIE
                exp5_slice = global_expinf5yr_monthly.loc[:current_decision_date].dropna()
                if len(exp5_slice) >= 4:
                    level_ok = (exp5_slice.iloc[-1] > 2.0)
                    breakeven_mom = (exp5_slice.iloc[-1] > exp5_slice.iloc[-4])
                    inflation_on = level_ok and (breakeven_mom or sector_ratio_positive)
                else:
                    inflation_on = sector_ratio_positive

            # 3. Kvadranter
            if growth_up and inflation_on:
                target_weights = {'XLE': 1.0}              # Reflation
            elif growth_up and not inflation_on:
                target_weights = {'XLK': 1.0}              # Goldilocks
            elif not growth_up and inflation_on:
                target_weights = {'XLU': 1.0}              # Stagflation
            else:
                target_weights = {'XLP': 0.5, 'IEF': 0.5}  # Deflation

        # -------------------------------------------------------------
        # STRATEGI 2: DGA
        # -------------------------------------------------------------
        elif 'DGA' in strategy_mode:
            tip_ts, _ = get_asset_series_recursive(DGA_TIP_ASSET, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 13)
            tip_sma12 = tip_ts.rolling(12).mean().iloc[-1] if tip_ts is not None and len(tip_ts.dropna()) >= 12 else np.nan
            tip_ok = pd.notna(tip_sma12) and tip_ts.iloc[-1] > tip_sma12
            
            if global_shiller_data is None: div_yield_ok = False
            else:
                shiller_slice = global_shiller_data.loc[:current_decision_date]
                current_yield = shiller_slice['SP500_Dividend_Yield'].iloc[-1] if not shiller_slice.empty else np.nan
                div_yield_ok = pd.notna(current_yield) and current_yield >= 0.016

            yield_curve_ok = True
            yield_10y_hist = global_monthly_yields[DGA_YIELD_10Y].loc[:current_decision_date] if DGA_YIELD_10Y in global_monthly_yields else pd.Series(dtype=float)
            yield_3m_hist = global_monthly_yields[DGA_YIELD_3M].loc[:current_decision_date] if DGA_YIELD_3M in global_monthly_yields else pd.Series(dtype=float)
            
            if len(yield_10y_hist) > 15 and len(yield_3m_hist) > 15:
                for months_ago in range(7, 16):
                    check_date = current_decision_date - relativedelta(months=months_ago)
                    try:
                        actual_check_date = yield_10y_hist.index[yield_10y_hist.index <= check_date][-1]
                        y10, y3 = yield_10y_hist.get(actual_check_date), yield_3m_hist.get(actual_check_date)
                        if pd.notna(y10) and pd.notna(y3) and (y10 - y3 < -0.005): 
                            yield_curve_ok = False; break
                    except IndexError:
                        yield_curve_ok = False; break
            else:
                yield_curve_ok = False
            
            is_risk_on = tip_ok and div_yield_ok and yield_curve_ok
            
            if is_risk_on:
                universe, lookbacks = DGA_RISK_ON_ASSETS, [1, 3, 6, 9, 12]
                mom_scores = {asset: calculate_average_momentum(ts, lookbacks) 
                              for asset in universe if (ts := get_asset_series_recursive(asset, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 13)[0]) is not None}
                chosen_asset = max(mom_scores, key=lambda k: mom_scores.get(k, -np.inf)) if mom_scores else None
                target_weights = {chosen_asset: 1.0} if chosen_asset else {cash_proxy: 1.0}
            else:
                universe = DGA_RISK_OFF_ASSETS
                mom_scores = {asset: (ts.iloc[-1] / ts.rolling(6).mean().iloc[-1] - 1) if ts is not None and len(ts.dropna())>=6 else -np.inf 
                              for asset in universe if (ts := get_asset_series_recursive(asset, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 7)[0]) is not None}
                
                positive_mom_assets = {k: v for k, v in mom_scores.items() if v > 0}
                chosen_asset = max(positive_mom_assets, key=positive_mom_assets.get) if positive_mom_assets else cash_proxy
                target_weights = {chosen_asset: 1.0}

        # -------------------------------------------------------------
        # STRATEGI 3: EAA-OFFENSIVE
        # -------------------------------------------------------------
        elif 'EAA-Offensive' in strategy_mode:
            available_assets = [a for a in EAA_UNIVERSE if get_asset_series_recursive(a, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 13, 12)[0] is not None]
            if not available_assets:
                target_weights = {EAA_CASH_PROXY: 1.0}
            else:
                N = len(available_assets)
                NTop = min(floor(1 + sqrt(N)), floor(N / 2))
                scores, num_negative_returns = {}, 0
                
                ew_series_list = []
                for asset in available_assets:
                    ts, _ = get_asset_series_recursive(asset, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 1, 0)
                    if ts is not None:
                        ts.name = asset
                        ew_series_list.append(ts)
                
                if not ew_series_list:
                    target_weights = {EAA_CASH_PROXY: 1.0}
                else:
                    ew_index_data = pd.concat(ew_series_list, axis=1, sort=False).ffill()
                    ew_index_returns = ew_index_data.pct_change().mean(axis=1)

                    for asset in available_assets:
                        ts, _ = get_asset_series_recursive(asset, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 13, 12)
                        ri = calculate_average_momentum(ts, [1, 3, 6, 12])
                        if pd.isna(ri) or ri <= 0:
                            if pd.notna(ri) and ri <= 0: num_negative_returns += 1
                            scores[asset] = -np.inf
                        else:
                            asset_returns = ts.pct_change()
                            ci = asset_returns.rolling(12).corr(ew_index_returns).iloc[-1]
                            if pd.isna(ci): ci = 0.5
                            scores[asset] = (1 - ci) * (ri ** 2)
                    
                    cash_weight = num_negative_returns / N if N > 0 else 1.0
                    top_assets = sorted(scores, key=scores.get, reverse=True)[:NTop]
                    final_weights = {}
                    total_score = sum(scores[asset] for asset in top_assets if scores[asset] > 0)

                    if total_score > 0:
                        for asset in top_assets:
                            if scores[asset] > 0: final_weights[asset] = scores[asset] / total_score
                    
                    equity_weight = 1 - cash_weight
                    for asset in final_weights: final_weights[asset] *= equity_weight
                    if cash_weight > 0: final_weights[EAA_CASH_PROXY] = final_weights.get(EAA_CASH_PROXY, 0) + cash_weight
                    target_weights = final_weights if final_weights else {EAA_CASH_PROXY: 1.0}

        # -------------------------------------------------------------
        # STRATEGI 4: PAPA BEAR
        # -------------------------------------------------------------
        elif 'PapaBear' in strategy_mode:
            mom_scores = {asset: calculate_average_momentum(ts, [3, 6, 12]) for asset in PAPA_BEAR_UNIVERSE if (ts := get_asset_series_recursive(asset, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 13)[0]) is not None}
            valid_scores = {k: v for k, v in mom_scores.items() if pd.notna(v)}
            target_weights = {asset: 1/3 for asset in sorted(valid_scores, key=valid_scores.get, reverse=True)[:3]} if valid_scores else {cash_proxy: 1.0}

        # -------------------------------------------------------------
        # STRATEGI 5: GTAA AGGRESSIVE 3
        # -------------------------------------------------------------
        elif 'GTAA-AG3' in strategy_mode:
            mom_scores = {asset: calculate_average_momentum(ts, [1, 3, 6, 12]) for asset in GTAA_UNIVERSE if (ts := get_asset_series_recursive(asset, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 13)[0]) is not None}
            valid_scores = {k: v for k, v in mom_scores.items() if pd.notna(v)}
            if valid_scores:
                top_3 = sorted(valid_scores, key=valid_scores.get, reverse=True)[:3]
                final_weights = {}
                for asset in top_3:
                    ts, _ = get_asset_series_recursive(asset, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 11)
                    if ts is not None and len(ts.dropna()) >= 11:
                        sma10 = ts.rolling(window=10).mean().iloc[-1]
                        final_weights[asset if pd.notna(sma10) and ts.iloc[-1] > sma10 else cash_proxy] = final_weights.get(asset if pd.notna(sma10) and ts.iloc[-1] > sma10 else cash_proxy, 0) + 1/3
                    else: final_weights[cash_proxy] = final_weights.get(cash_proxy, 0) + 1/3
                target_weights = final_weights
            else: target_weights = {cash_proxy: 1.0}

        # -------------------------------------------------------------
        # STRATEGI 6: ADM DUAL BOND
        # -------------------------------------------------------------
        elif 'ADM_DB' in strategy_mode:
            mom_scores = {}
            for asset in ADM_EQUITY_ASSETS:
                ts, _ = get_asset_series_recursive(asset, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 7)
                mom_scores[asset] = calculate_average_momentum(ts, [1, 3, 6])
            
            spy_score, scz_score = mom_scores.get(ADM_EQUITY_ASSETS[0]), mom_scores.get(ADM_EQUITY_ASSETS[1])
            chosen_asset = None
            if pd.notna(spy_score) and pd.notna(scz_score):
                if spy_score > scz_score and spy_score > 0: chosen_asset = ADM_EQUITY_ASSETS[0]
                elif scz_score > spy_score and scz_score > 0: chosen_asset = ADM_EQUITY_ASSETS[1]
            
            if chosen_asset is None:
                bond_scores = {}
                for asset in ADM_BOND_ASSETS:
                    ts, _ = get_asset_series_recursive(asset, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 2)
                    bond_scores[asset] = calculate_total_return(ts, 1)

                tlt_ret, tip_ret = bond_scores.get(ADM_BOND_ASSETS[0]), bond_scores.get(ADM_BOND_ASSETS[1])
                if pd.notna(tlt_ret) and pd.notna(tip_ret):
                    chosen_asset = ADM_BOND_ASSETS[0] if tlt_ret >= tip_ret else ADM_BOND_ASSETS[1]
                elif pd.notna(tlt_ret): chosen_asset = ADM_BOND_ASSETS[0]
                elif pd.notna(tip_ret): chosen_asset = ADM_BOND_ASSETS[1]
                else: chosen_asset = cash_proxy
            
            target_weights = {chosen_asset: 1.0} if chosen_asset else {cash_proxy: 1.0}

        # -------------------------------------------------------------
        # STRATEGI 7: HAA
        # -------------------------------------------------------------
        elif 'HAA' in strategy_mode:
            ief_ts, _ = get_asset_series_recursive('IEF', current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 13)
            cash_ts, _ = get_asset_series_recursive(cash_proxy, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 13)
            
            mom_ief = calculate_average_momentum(ief_ts, [1, 3, 6, 12])
            mom_cash = calculate_average_momentum(cash_ts, [1, 3, 6, 12])
            
            if pd.notna(mom_ief) and pd.notna(mom_cash):
                safe_asset = 'IEF' if mom_ief >= mom_cash else cash_proxy
            elif pd.notna(mom_ief):
                safe_asset = 'IEF'
            else:
                safe_asset = cash_proxy
            
            tip_ts, _ = get_asset_series_recursive(HAA_CANARY_ASSET, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 13)
            tip_mom = calculate_average_momentum(tip_ts, [1, 3, 6, 12])
            is_offensive = pd.notna(tip_mom) and tip_mom > 0

            if not is_offensive:
                target_weights = {safe_asset: 1.0}
            else:
                offensive_mom_scores = {asset: calculate_average_momentum(ts, [1, 3, 6, 12]) for asset in HAA_OFFENSIVE_UNIVERSE if (ts := get_asset_series_recursive(asset, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 13)[0]) is not None}
                valid_scores = {k: v for k, v in offensive_mom_scores.items() if pd.notna(v)}
                if not valid_scores:
                    target_weights = {safe_asset: 1.0}
                else:
                    top_4_assets = sorted(valid_scores, key=valid_scores.get, reverse=True)[:4]
                    final_weights = {}
                    for asset in top_4_assets:
                        final_weights[asset if valid_scores[asset] > 0 else safe_asset] = final_weights.get(asset if valid_scores[asset] > 0 else safe_asset, 0) + 0.25
                    if len(top_4_assets) < 4:
                        final_weights[safe_asset] = final_weights.get(safe_asset, 0) + (4 - len(top_4_assets)) * 0.25
                    target_weights = final_weights

        # -------------------------------------------------------------
        # STRATEGI 8: COMBINED BAA / O3
        # -------------------------------------------------------------
        elif 'Combined' in strategy_mode:
            is_risk_on, _, _ = check_canary_signal_baa(current_decision_date, [])
            universe = COMBINED_OFFENSIVE_UNIVERSE if is_risk_on else COMBINED_DEFENSIVE_UNIVERSE
            target_weights, _ = run_optimum3_selection(universe, current_decision_date, [])

        # -------------------------------------------------------------
        # STRATEGI 9: OPTIMUM3
        # -------------------------------------------------------------
        elif 'Optimum3' in strategy_mode:
            target_weights, _ = run_optimum3_selection(O3_UNIVERSE, current_decision_date, [])

        # -------------------------------------------------------------
        # STRATEGI 10: BOLD ASSET ALLOCATION (BAA)
        # -------------------------------------------------------------
        elif 'BAA' in strategy_mode:
            is_risk_on, _, _ = check_canary_signal_baa(current_decision_date, [])
            if is_risk_on:
                mom_scores = {asset: calculate_13612w_momentum(ts) for asset in BAA_OFFENSIVE_AGGRESSIVE if (ts := get_asset_series_recursive(asset, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 13)[0]) is not None}
                valid_scores = {k:v for k,v in mom_scores.items() if pd.notna(v)}
                target_weights = {max(valid_scores, key=valid_scores.get): 1.0} if valid_scores else {cash_proxy: 1.0}
            else:
                mom_scores = {asset: calculate_13612w_momentum(ts) for asset in BAA_DEFENSIVE if (ts := get_asset_series_recursive(asset, current_decision_date, global_adj_close_monthly, global_adj_close_daily, global_daily_returns, 13)[0]) is not None}
                valid_scores = {k:v for k,v in mom_scores.items() if pd.notna(v)}
                top_defensive = sorted(valid_scores.items(), key=lambda x:x[1], reverse=True)[:3]
                final_weights = {}
                for asset, mom in top_defensive:
                    final_weights[asset if mom > 0 else cash_proxy] = final_weights.get(asset if mom > 0 else cash_proxy, 0) + (1/3)
                if len(top_defensive) < 3:
                    final_weights[cash_proxy] = final_weights.get(cash_proxy, 0) + (3 - len(top_defensive)) * (1/3)
                target_weights = final_weights
        
        weights_history[current_decision_date] = target_weights
        if i > first_valid_month_idx:
            previous_decision_date = global_adj_close_monthly.index[i-1]
            prev_weights = weights_history.get(previous_decision_date, {})
            monthly_ret = 0.0
            
            all_assets_turnover = set(prev_weights.keys()) | set(target_weights.keys())
            turnover = sum(abs(target_weights.get(a, 0) - prev_weights.get(a, 0)) for a in all_assets_turnover) / 2
            transaction_cost = turnover * (TRANSACTION_COST_PCT / 100.0)

            for asset, weight in prev_weights.items():
                p_curr_series, p_prev_series = global_adj_close_monthly.loc[current_decision_date], global_adj_close_monthly.loc[previous_decision_date]
                asset_to_price, price_curr, price_prev = asset, np.nan, np.nan
                while asset_to_price:
                    if asset_to_price in p_curr_series and pd.notna(p_curr_series[asset_to_price]) and asset_to_price in p_prev_series and pd.notna(p_prev_series[asset_to_price]):
                        price_curr, price_prev = p_curr_series[asset_to_price], p_prev_series[asset_to_price]; break
                    asset_to_price = proxy_map.get(asset_to_price)
                if pd.notna(price_curr) and pd.notna(price_prev) and price_prev != 0:
                    monthly_ret += weight * ((price_curr / price_prev) - 1)
            
            portfolio_history[current_decision_date] = portfolio_history[previous_decision_date] * (1 + monthly_ret - transaction_cost)

    if len(global_adj_close_monthly) <= first_valid_month_idx + 1: return None
    portfolio_history = portfolio_history.loc[global_adj_close_monthly.index[first_valid_month_idx + 1]:]
    if portfolio_history.empty: return None
    returns = portfolio_history.pct_change().dropna()
    if returns.empty: return None
    
    num_years = (portfolio_history.index[-1] - portfolio_history.index[0]).days / 365.25
    cagr = (portfolio_history.iloc[-1] / portfolio_history.iloc[0]) ** (1/num_years) - 1 if num_years > 0 else 0.0
    volatility = returns.std() * np.sqrt(12)
    sharpe = cagr / volatility if volatility != 0 else 0
    downside_returns = returns[returns < 0]; downside_std = downside_returns.std() * np.sqrt(12) if not downside_returns.empty else 0
    sortino = cagr / downside_std if downside_std != 0 else 0
    rolling_peak = portfolio_history.expanding(min_periods=1).max()
    drawdown_series = (portfolio_history / rolling_peak) - 1; max_drawdown = drawdown_series.min()
    max_drawdown_date = drawdown_series.idxmin()
    best_month, worst_month = returns.max(), returns.min()
    pct_profitable_months = (returns > 0).sum() / len(returns) if len(returns) > 0 else 0
    in_drawdown = drawdown_series < 0
    drawdown_blocks = (in_drawdown != in_drawdown.shift()).cumsum()
    drawdown_lengths = in_drawdown.groupby(drawdown_blocks).sum()
    drawdown_periods = drawdown_lengths[drawdown_lengths > 0]
    longest_drawdown = int(drawdown_periods.max()) if not drawdown_periods.empty else 0
    ulcer_index = np.sqrt(np.mean(drawdown_series**2))
    upi = cagr / ulcer_index if ulcer_index != 0 else 0
    yearly_returns = portfolio_history.resample('YE').last().pct_change().fillna(0)
    yearly_by_year = yearly_returns.copy()
    yearly_by_year.index = yearly_by_year.index.year
    sorted_dates = sorted(weights_history.keys())
    turnover_dates = [d for d in sorted_dates if d >= portfolio_history.index[0]]
    monthly_turnover = []
    if len(turnover_dates) > 1:
        for j in range(1, len(turnover_dates)):
            prev_weights, curr_weights = weights_history.get(turnover_dates[j-1], {}), weights_history.get(turnover_dates[j], {})
            all_assets = set(prev_weights.keys()) | set(curr_weights.keys())
            turnover = sum(abs(curr_weights.get(a, 0) - prev_weights.get(a, 0)) for a in all_assets) / 2
            monthly_turnover.append(turnover)
    annual_turnover = np.mean(monthly_turnover) * 12 if monthly_turnover else 0
    avg_rebalances_yr = len(monthly_turnover) / num_years if num_years > 0 else 0
    
    stats = {
        'Årlig avkastning': cagr * 100, 'Årlig volatilitet': volatility * 100, 'Sharpe Ratio': sharpe, 'Sortino Ratio': sortino,
        'Max Drawdown': max_drawdown * 100, 'Max Drawdown Dato': max_drawdown_date, 'Lengste Drawdown (mnd)': longest_drawdown,
        'Ulcer Performance Index': upi, 'Andel positive måneder': pct_profitable_months * 100, 'Beste måned': best_month * 100,
        'Verste måned': worst_month * 100, 'Snitt rebalanseringer/år': avg_rebalances_yr, 'Årlig omsetning': annual_turnover * 100,
        'Avkastning 2000': yearly_by_year.get(2000, np.nan) * 100,
        'Avkastning 2008': yearly_by_year.get(2008, np.nan) * 100,
        'Avkastning 2022': yearly_by_year.get(2022, np.nan) * 100
    }
    
    return {'history': portfolio_history, 'drawdown': drawdown_series, 'stats': stats, 
            'weights_history': pd.DataFrame.from_dict(weights_history, orient='index').fillna(0), 
            'monthly_returns': returns, 'yearly_returns': yearly_returns}

# ==============================================================================
#           RAPPORTERING OG VISUALISERING
# ==============================================================================
def calculate_benchmark_stats(benchmark_ticker, start_date, end_date):
    if benchmark_ticker not in global_adj_close_monthly.columns: return {}
    prices = global_adj_close_monthly[benchmark_ticker].loc[start_date:end_date]
    if prices.empty or prices.isnull().all(): return {}
    returns = prices.pct_change().dropna()
    if returns.empty: return {}
    
    num_years = (prices.index[-1] - prices.index[0]).days / 365.25
    cagr = (prices.iloc[-1] / prices.iloc[0]) ** (1/num_years) - 1 if num_years > 0 else 0.0
    volatility = returns.std() * np.sqrt(12)
    rolling_peak = prices.expanding(min_periods=1).max()
    drawdown_series = (prices / rolling_peak) - 1; max_drawdown = drawdown_series.min()
    max_drawdown_date = drawdown_series.idxmin()
    in_drawdown = drawdown_series < 0
    drawdown_blocks = (in_drawdown != in_drawdown.shift()).cumsum()
    drawdown_lengths = in_drawdown.groupby(drawdown_blocks).sum()
    drawdown_periods = drawdown_lengths[drawdown_lengths > 0]
    longest_drawdown = int(drawdown_periods.max()) if not drawdown_periods.empty else 0

    return {
        'Årlig avkastning': cagr * 100, 'Årlig volatilitet': volatility * 100, 'Max Drawdown': max_drawdown * 100,
        'Max Drawdown Dato': max_drawdown_date, 'Lengste Drawdown (mnd)': longest_drawdown,
    }

def present_summary_table(all_results):
    print("\n\n" + "#"*100); print(" " * 35 + "SAMLET OVERSIKT OVER STRATEGIER"); print("#"*100)
    summary_data = {
        res['full_name']: {
            'CAGR (%)': f"{res['stats'].get('Årlig avkastning', 0):.2f}",
            'Volatilitet (%)': f"{res['stats'].get('Årlig volatilitet', 0):.2f}",
            'Max Drawdown (%)': f"{res['stats'].get('Max Drawdown', 0):.2f}",
            'Sharpe Ratio': f"{res['stats'].get('Sharpe Ratio', 0):.2f}",
            'Sortino Ratio': f"{res['stats'].get('Sortino Ratio', 0):.2f}",
            'Calmar Ratio': f"{(res['stats'].get('Årlig avkastning', 0) / abs(res['stats'].get('Max Drawdown', -1)) if res['stats'].get('Max Drawdown') != 0 else 0):.2f}",
            'Årlig Omsetning (%)': f"{res['stats'].get('Årlig omsetning', 0):.2f}"
        } for name, res in all_results.items()
    }
    summary_df = pd.DataFrame(summary_data).T
    print(summary_df.to_string()); print("#"*100)

def present_detailed_reports(all_results):
    for res_name, res in all_results.items():
        print("\n\n" + "="*80); print(f"            STRATEGI: {res['full_name']}"); print("="*80)
        print("\n--- Summary Statistics ---")
        strat_stats = res['stats']
        start_dt, end_dt = res['history'].index[0], res['history'].index[-1]
        bench_stats = calculate_benchmark_stats(benchmark_ticker, start_dt, end_dt)
        stats_data = []
        stat_order = ['Årlig avkastning', 'Årlig volatilitet', 'Sharpe Ratio', 'Sortino Ratio', 'Max Drawdown', 'Max Drawdown Dato',
                      'Lengste Drawdown (mnd)', 'Ulcer Performance Index', 'Andel positive måneder', 'Beste måned', 'Verste måned',
                      'Snitt rebalanseringer/år', 'Årlig omsetning', 'Avkastning 2000', 'Avkastning 2008', 'Avkastning 2022']
        for stat_name in stat_order:
            strat_val, bench_val = strat_stats.get(stat_name, 'N/A'), bench_stats.get(stat_name, 'N/A')
            unit = '%' if any(x in stat_name for x in ['%', 'avkastning', 'volatilitet', 'Drawdown', 'måneder', 'måned', 'omsetning']) else ''
            
            if isinstance(strat_val, float): strat_val_str = f"{strat_val:.2f}{unit}"
            elif isinstance(strat_val, pd.Timestamp): strat_val_str = strat_val.strftime('%Y-%m')
            else: strat_val_str = str(strat_val)

            if isinstance(bench_val, float): bench_val_str = f"{bench_val:.2f}{unit}"
            elif isinstance(bench_val, pd.Timestamp): bench_val_str = bench_val.strftime('%Y-%m')
            else: bench_val_str = str(bench_val)

            stats_data.append({'Statistikk': stat_name, 'Strategi': strat_val_str, 'Benchmark': bench_val_str})
        
        stats_df = pd.DataFrame(stats_data).set_index('Statistikk'); print(stats_df.to_string())
        print(f"\n\n--- Månedlig & Årlig Avkastning (%) ---")
        monthly_returns = res['monthly_returns'] * 100
        df = pd.DataFrame({'Return': monthly_returns}); df['Year'], df['Month'] = df.index.year, df.index.strftime('%b')
        month_order = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
        pivot_df = df.pivot_table(index='Year', columns='Month', values='Return').reindex(columns=month_order)
        yearly_returns_pct = res['yearly_returns'] * 100; yearly_returns_pct.index = yearly_returns_pct.index.year
        pivot_df['Total'] = yearly_returns_pct; print(pivot_df.to_string(float_format="%.1f", na_rep=''))

def present_rolling_rank_analysis(all_results):
    print("\n\n" + "#"*100); print(" " * 30 + "ANALYSE: RULLERENDE 3-ÅRS AVKASTNINGSRANGERING"); print("#"*100)
    histories = {res['full_name']: res['history'] for res in all_results.values()}
    df_histories = pd.DataFrame(histories)

    if df_histories.shape[0] < 36:
        print("Ikke nok data for en meningsfull rullerende 3-års analyse."); print("#"*100); return

    rolling_returns = (df_histories.iloc[35:].values / df_histories.iloc[:-35].values) - 1
    rolling_returns = pd.DataFrame(rolling_returns, index=df_histories.index[35:], columns=df_histories.columns)
    
    ranks = rolling_returns.rank(axis=1, ascending=False, method='min')
    num_strategies, num_periods = len(all_results), len(ranks)
    rank_counts = {
        name: {
            '#1 (%)': (ranks[name] == 1).sum() / num_periods * 100,
            'Topp 3 (%)': (ranks[name] <= 3).sum() / num_periods * 100,
            'Øvre Halvdel (%)': (ranks[name] <= num_strategies / 2).sum() / num_periods * 100,
            'Nedre Halvdel (%)': (ranks[name] > num_strategies / 2).sum() / num_periods * 100,
            'Sisteplass (%)': (ranks[name] == num_strategies).sum() / num_periods * 100,
        } for name in histories.keys()
    }
    rank_df = pd.DataFrame(rank_counts).T.sort_values(by='Topp 3 (%)', ascending=False)
    print(rank_df.map(lambda x: f"{x:.1f}%").to_string()); print("#"*100)

def present_decade_analysis(all_results):
    print("\n\n" + "#"*100); print(" " * 35 + "TIÅR-FOR-TIÅR ANALYSE (REGIMER)"); print("#"*100)
    decade_data = {}
    for name, res in all_results.items():
        hist = res['history']
        if hist.empty: continue
        decades = {}
        for start_year in [1980, 1990, 2000, 2010, 2020]:
            end_year = start_year + 9
            slice_hist = hist[(hist.index.year >= start_year) & (hist.index.year <= end_year)]
            if len(slice_hist) > 12:
                num_years = (slice_hist.index[-1] - slice_hist.index[0]).days / 365.25
                cagr = (slice_hist.iloc[-1] / slice_hist.iloc[0]) ** (1/num_years) - 1 if num_years > 0 else 0.0
                decades[f"{start_year}-tallet"] = f"{cagr*100:.1f}%"
            else:
                decades[f"{start_year}-tallet"] = "N/A"
        decade_data[res['full_name']] = decades
    df_decades = pd.DataFrame(decade_data).T
    print(df_decades.to_string()); print("#"*100)

def present_correlation_matrix(all_results):
    print("\n\n" + "#"*100); print(" " * 25 + "KORRELASJONSMATRISE (MÅNEDLIG AVKASTNING)"); print("#"*100)
    returns_dict = {res['full_name']: res['monthly_returns'] for res in all_results.values() if not res['monthly_returns'].empty}
    if not returns_dict: return
    df_returns = pd.DataFrame(returns_dict).dropna()
    corr_matrix = df_returns.corr()
    print(corr_matrix.to_string(float_format="%.2f")); print("#"*100)

def find_best_ensembles(all_results):
    print("\n\n" + "#"*100); print(" " * 25 + "BRUTE-FORCE ENSEMBLE OPTIMERER (META-STRATEGIER)"); print("#"*100)
    returns_dict = {res['full_name']: res['monthly_returns'] for res in all_results.values() if not res['monthly_returns'].empty}
    if len(returns_dict) < 2: return
    df_returns = pd.DataFrame(returns_dict).dropna()
    
    def calc_metrics(ret_series):
        if ret_series.empty: return 0, 0, 0
        cum_ret = (1 + ret_series).cumprod()
        num_years = len(ret_series) / 12
        cagr = cum_ret.iloc[-1] ** (1/num_years) - 1 if num_years > 0 else 0
        rolling_max = cum_ret.expanding(min_periods=1).max()
        max_dd = ((cum_ret / rolling_max) - 1).min()
        calmar = cagr / abs(max_dd) if max_dd != 0 else 0
        return cagr * 100, max_dd * 100, calmar

    combinations_2 = list(combinations(df_returns.columns, 2))
    results_2 = []
    for combo in combinations_2:
        combo_ret = df_returns[list(combo)].mean(axis=1)
        cagr, max_dd, calmar = calc_metrics(combo_ret)
        results_2.append({'Kombinasjon': f"{combo[0]} + \n{combo[1]}", 'CAGR': cagr, 'Max DD': max_dd, 'Calmar': calmar})
    
    df_res_2 = pd.DataFrame(results_2).sort_values(by='Calmar', ascending=False).head(5)
    print("\nTopp 5: Kombinasjoner av 2 strategier (50/50):")
    print(df_res_2.to_string(index=False, float_format="%.2f"))
    
    if len(returns_dict) >= 3:
        combinations_3 = list(combinations(df_returns.columns, 3))
        results_3 = []
        for combo in combinations_3:
            combo_ret = df_returns[list(combo)].mean(axis=1)
            cagr, max_dd, calmar = calc_metrics(combo_ret)
            results_3.append({'Kombinasjon': f"{combo[0]} + \n{combo[1]} + \n{combo[2]}", 'CAGR': cagr, 'Max DD': max_dd, 'Calmar': calmar})
        
        df_res_3 = pd.DataFrame(results_3).sort_values(by='Calmar', ascending=False).head(5)
        print("\nTopp 5: Kombinasjoner av 3 strategier (33/33/33):")
        print(df_res_3.to_string(index=False, float_format="%.2f"))
    print("#"*100)

def present_visual_summary(all_results, benchmark_ticker):
    if not all_results: return
    print("\n" + "="*80); print(" " * 28 + "VISUELL SAMMENLIGNING"); print("="*80)
    
    try:
        num_strategies = len(all_results)
        fig = plt.figure(figsize=(min(26, 6 * num_strategies), 16))
        gs = gridspec.GridSpec(3, num_strategies, figure=fig, height_ratios=[3, 1.5, 1.5])
        ax_performance = fig.add_subplot(gs[0, :])
        ax_drawdown = fig.add_subplot(gs[1, :], sharex=ax_performance)
        pie_axes = [fig.add_subplot(gs[2, i]) for i in range(num_strategies)]
        fig.suptitle("Strategianalyse: Avkastning, Risiko og Gjennomsnittlig Allokering", fontsize=20)
        colors = plt.get_cmap('tab20').colors
        
        for i, res in enumerate(all_results.values()):
            ax_performance.plot(res['history'].index, res['history'].values, label=res['full_name'], color=colors[i % len(colors)], lw=2)
        start_date_actual = min(res['history'].index[0] for res in all_results.values() if not res['history'].empty)
        if benchmark_ticker in global_adj_close_monthly.columns:
            benchmark_prices = global_adj_close_monthly[benchmark_ticker].loc[start_date_actual:]
            if not benchmark_prices.empty and not benchmark_prices.isnull().all():
                norm_benchmark = (benchmark_prices / benchmark_prices.iloc[0]) * list(all_results.values())[0]['history'].iloc[0]
                ax_performance.plot(norm_benchmark.index, norm_benchmark.values, label=f'Benchmark ({benchmark_ticker})', color='gray', linestyle='--', lw=1.5)
        
        ax_performance.set_ylabel("Porteføljeverdi (Log-skala)"); ax_performance.set_yscale('log')
        ax_performance.grid(True, which='both', linestyle='--', linewidth=0.5); ax_performance.legend(fontsize='small')
        ax_performance.set_title("Historisk Avkastning", fontsize=14)
        
        for i, res in enumerate(all_results.values()):
            ax_drawdown.plot(res['drawdown'].index, res['drawdown'].values * 100, label=res['full_name'], color=colors[i % len(colors)], alpha=0.8)
        ax_drawdown.set_ylabel("Drawdown (%)"); ax_drawdown.set_xlabel("Dato")
        ax_drawdown.grid(True, which='both', linestyle='--', linewidth=0.5); ax_drawdown.set_title("Historisk Drawdown", fontsize=14)
        
        for i, (res_name, res) in enumerate(all_results.items()):
            ax_pie = pie_axes[i]
            weights_df = res['weights_history']
            if not weights_df.empty:
                avg_weights = weights_df.mean()
                pie_data = avg_weights[avg_weights > 0.01].sort_values(ascending=False)
                if not pie_data.empty:
                    labels, sizes = pie_data.index, pie_data.values
                    pie_colors = [mcolors.to_rgba(c) for c in plt.get_cmap('viridis_r')(np.linspace(0.1, 0.9, len(labels)))]
                    ax_pie.pie(sizes, labels=labels, autopct='%1.1f%%', startangle=90, textprops={'fontsize': 8}, colors=pie_colors, pctdistance=0.85)
                    ax_pie.axis('equal')
                else: ax_pie.text(0.5, 0.5, '100% Kontanter', ha='center', va='center', fontsize=12); ax_pie.axis('off')
            else: ax_pie.text(0.5, 0.5, 'Ingen data', ha='center', va='center'); ax_pie.axis('off')
            ax_pie.set_title(f"Gj.snitt Allokering:\n{res['full_name']}", fontsize=9)
        
        fig.tight_layout(rect=[0, 0, 1, 0.96])
        print("\nViser samlet plot... Lukk plot-vinduet for å fullføre skriptet.")
        plt.show()
    except Exception as e: print(f"\nEn feil oppstod under plotting: {e}")

# ==============================================================================
#           JSON- OG JS-EKSPORT FOR WEBAPP (RAPTOR QS DASHBOARD)
# ==============================================================================
def _safe_float(x):
    try:
        if x is None: return None
        xf = float(x)
        return None if (np.isnan(xf) or np.isinf(xf)) else xf
    except (TypeError, ValueError): return None

def _series_to_records(series, value_key='value'):
    if series is None or series.empty: return []
    return [{'date': dt.strftime('%Y-%m-%d'), value_key: _safe_float(val)} for dt, val in series.items()]

def _build_monthly_table(monthly_returns, yearly_returns):
    monthly_pct = monthly_returns * 100
    df = pd.DataFrame({'Return': monthly_pct})
    df['Year'] = df.index.year; df['Month'] = df.index.strftime('%b')
    month_order = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    pivot_df = df.pivot_table(index='Year', columns='Month', values='Return').reindex(columns=month_order)
    yearly_pct = yearly_returns * 100; yearly_pct.index = yearly_pct.index.year
    pivot_df['Total'] = yearly_pct

    rows = []
    for year, row in pivot_df.iterrows():
        row_dict = {'year': int(year)}
        for m in month_order: row_dict[m] = _safe_float(row.get(m))
        row_dict['Total'] = _safe_float(row.get('Total'))
        rows.append(row_dict)
    return rows

def _build_weights_history(weights_df):
    if weights_df is None or weights_df.empty: return []
    long_format = weights_df.stack().reset_index()
    long_format.columns = ['Date', 'Asset', 'Allocation']
    long_format = long_format[long_format['Allocation'] > 0.001].sort_values(by='Date', ascending=True)
    return [{'date': r['Date'].strftime('%Y-%m-%d'), 'asset': str(r['Asset']), 'allocation': _safe_float(r['Allocation'])} for _, r in long_format.iterrows()]

def _build_stats_dict(stats):
    out = {}
    for k, v in stats.items():
        out[k] = v.strftime('%Y-%m-%d') if isinstance(v, pd.Timestamp) else _safe_float(v)
    return out

def _sanitize_for_json(obj):
    if isinstance(obj, dict): return {k: _sanitize_for_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)): return [_sanitize_for_json(v) for v in obj]
    if isinstance(obj, (np.floating, float)):
        f = float(obj); return None if (np.isnan(f) or np.isinf(f)) else f
    if isinstance(obj, (np.integer,)): return int(obj)
    if isinstance(obj, np.bool_): return bool(obj)
    if isinstance(obj, pd.Timestamp): return obj.strftime('%Y-%m-%d')
    if obj is pd.NaT: return None
    return obj

def export_results_to_json(all_results, benchmark_ticker, output_path='raptor_qs_backtest_data.json', write_js=True):
    print("\n" + "#" * 100)
    print(" " * 28 + "EKSPORTERER RESULTATER TIL JSON OG JS FOR WEBAPP")
    print("#" * 100)

    export = {
        'meta': {
            'generated_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
            'benchmark_ticker': benchmark_ticker,
            'start_date': start_date,
            'end_date': end_date,
            'transaction_cost_pct': TRANSACTION_COST_PCT,
            'strategies': []
        },
        'strategies': {},
        'summary_table': {},
        'rolling_rank_analysis': {},
        'decade_analysis': {},
        'correlation_matrix': {},
        'ensembles': {'pairs': [], 'triples': []}
    }

    # 1. Per-strategi
    for key, res in all_results.items():
        full_name = res['full_name']
        export['meta']['strategies'].append(full_name)

        start_dt, end_dt = res['history'].index[0], res['history'].index[-1]
        bench_stats = calculate_benchmark_stats(benchmark_ticker, start_dt, end_dt)

        calmar = None
        strat_cagr, strat_mdd = res['stats'].get('Årlig avkastning'), res['stats'].get('Max Drawdown')
        if strat_mdd not in (None, 0) and not pd.isna(strat_mdd):
            calmar = strat_cagr / abs(strat_mdd)

        export['strategies'][key] = {
            'full_name': full_name,
            'history': _series_to_records(res['history'], 'value'),
            'drawdown': _series_to_records(res['drawdown'], 'value'),
            'stats': _build_stats_dict(res['stats']),
            'benchmark_stats': _build_stats_dict(bench_stats),
            'calmar_ratio': _safe_float(calmar),
            'monthly_table': _build_monthly_table(res['monthly_returns'], res['yearly_returns']),
            'weights_history': _build_weights_history(res['weights_history']),
            'monthly_returns': _series_to_records(res['monthly_returns'] * 100, 'value'),
        }

    # 2. Samlet oversiktstabell
    for key, res in all_results.items():
        s = res['stats']
        mdd = s.get('Max Drawdown', 0)
        calmar = (s.get('Årlig avkastning', 0) / abs(mdd)) if mdd not in (0, None) and not pd.isna(mdd) else 0
        export['summary_table'][key] = {
            'full_name': res['full_name'],
            'cagr': _safe_float(s.get('Årlig avkastning')),
            'volatility': _safe_float(s.get('Årlig volatilitet')),
            'max_drawdown': _safe_float(s.get('Max Drawdown')),
            'sharpe': _safe_float(s.get('Sharpe Ratio')),
            'sortino': _safe_float(s.get('Sortino Ratio')),
            'calmar': _safe_float(calmar),
            'annual_turnover': _safe_float(s.get('Årlig omsetning')),
        }

    # 3. Rullerende 3-års rangering
    histories = {res['full_name']: res['history'] for res in all_results.values()}
    df_histories = pd.DataFrame(histories)
    if df_histories.shape[0] >= 36:
        rolling_returns = (df_histories.iloc[35:].values / df_histories.iloc[:-35].values) - 1
        rolling_returns = pd.DataFrame(rolling_returns, index=df_histories.index[35:], columns=df_histories.columns)
        ranks = rolling_returns.rank(axis=1, ascending=False, method='min')
        num_strategies, num_periods = len(all_results), len(ranks)
        for name in histories.keys():
            export['rolling_rank_analysis'][name] = {
                'rank_1_pct': _safe_float((ranks[name] == 1).sum() / num_periods * 100),
                'top_3_pct': _safe_float((ranks[name] <= 3).sum() / num_periods * 100),
                'upper_half_pct': _safe_float((ranks[name] <= num_strategies / 2).sum() / num_periods * 100),
                'lower_half_pct': _safe_float((ranks[name] > num_strategies / 2).sum() / num_periods * 100),
                'last_place_pct': _safe_float((ranks[name] == num_strategies).sum() / num_periods * 100),
            }
    else:
        export['rolling_rank_analysis'] = None

    # 4. Tiår-for-tiår analyse
    for name, res in all_results.items():
        hist = res['history']
        if hist.empty: continue
        decades = {}
        for start_year in [1980, 1990, 2000, 2010, 2020]:
            end_year = start_year + 9
            slice_hist = hist[(hist.index.year >= start_year) & (hist.index.year <= end_year)]
            if len(slice_hist) > 12:
                num_years = (slice_hist.index[-1] - slice_hist.index[0]).days / 365.25
                cagr = (slice_hist.iloc[-1] / slice_hist.iloc[0]) ** (1 / num_years) - 1 if num_years > 0 else 0.0
                decades[f"{start_year}s"] = _safe_float(cagr * 100)
            else:
                decades[f"{start_year}s"] = None
        export['decade_analysis'][res['full_name']] = decades

    # 5. Korrelasjonsmatrise
    returns_dict = {res['full_name']: res['monthly_returns'] for res in all_results.values() if not res['monthly_returns'].empty}
    if returns_dict:
        df_returns = pd.DataFrame(returns_dict).dropna()
        corr_matrix = df_returns.corr()
        export['correlation_matrix'] = {
            'labels': list(corr_matrix.columns),
            'matrix': [[_safe_float(v) for v in row] for row in corr_matrix.values]
        }

    # 6. Ensemble-optimerer
    if len(returns_dict) >= 2:
        df_returns = pd.DataFrame(returns_dict).dropna()

        def calc_metrics(ret_series):
            if ret_series.empty: return 0, 0, 0
            cum_ret = (1 + ret_series).cumprod()
            num_years = len(ret_series) / 12
            cagr = cum_ret.iloc[-1] ** (1 / num_years) - 1 if num_years > 0 else 0
            rolling_max = cum_ret.expanding(min_periods=1).max()
            max_dd = ((cum_ret / rolling_max) - 1).min()
            calmar = cagr / abs(max_dd) if max_dd != 0 else 0
            return cagr * 100, max_dd * 100, calmar

        results_2 = []
        for combo in combinations(df_returns.columns, 2):
            combo_ret = df_returns[list(combo)].mean(axis=1)
            cagr, max_dd, calmar = calc_metrics(combo_ret)
            results_2.append({'members': list(combo), 'cagr': _safe_float(cagr), 'max_dd': _safe_float(max_dd), 'calmar': _safe_float(calmar)})
        results_2.sort(key=lambda r: (r['calmar'] if r['calmar'] is not None else -999), reverse=True)
        export['ensembles']['pairs'] = results_2[:5]

        if len(returns_dict) >= 3:
            results_3 = []
            for combo in combinations(df_returns.columns, 3):
                combo_ret = df_returns[list(combo)].mean(axis=1)
                cagr, max_dd, calmar = calc_metrics(combo_ret)
                results_3.append({'members': list(combo), 'cagr': _safe_float(cagr), 'max_dd': _safe_float(max_dd), 'calmar': _safe_float(calmar)})
            results_3.sort(key=lambda r: (r['calmar'] if r['calmar'] is not None else -999), reverse=True)
            export['ensembles']['triples'] = results_3[:5]

    # 7. Benchmark
    if benchmark_ticker in global_adj_close_monthly.columns:
        export['benchmark_series'] = _series_to_records(global_adj_close_monthly[benchmark_ticker].dropna(), 'value')
    else:
        export['benchmark_series'] = []

    # 8. Proxy-map, Fondnavn & Data-start
    export['proxy_map'] = {k: v for k, v in proxy_map.items() if v is not None}
    export['asset_names'] = ASSET_NAMES
    ticker_data_start = {}
    for ticker in global_adj_close_monthly.columns:
        series = global_adj_close_monthly[ticker].dropna()
        if not series.empty: ticker_data_start[ticker] = series.index[0].strftime('%Y-%m-%d')
    export['ticker_data_start'] = ticker_data_start

    # Saner alt før skriving
    clean_export = _sanitize_for_json(export)

    # Opprett målmappe automatisk hvis den ikke finnes
    parent_dir = os.path.dirname(output_path)
    if parent_dir:
        os.makedirs(parent_dir, exist_ok=True)

    # 1. Skriv standard JSON-fil
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(clean_export, f, ensure_ascii=False, separators=(',', ':'), allow_nan=False)

    # 2. Skriv også som JS-fil (valgfritt, for lokal file://-lasting uten CORS-feil)
    js_output_path = None
    if write_js:
        js_output_path = output_path.replace('.json', '.js')
        with open(js_output_path, 'w', encoding='utf-8') as f:
            f.write('window.RAPTOR_DATA = ' + json.dumps(clean_export, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + ';')

    file_size_mb = os.path.getsize(output_path) / (1024 * 1024)
    print(f"\nEksport fullført:")
    print(f" -> '{output_path}' ({file_size_mb:.2f} MB)")
    if js_output_path:
        print(f" -> '{js_output_path}' (for automatisk lokal lasting)")
    print(f"Strategier eksportert ({len(export['meta']['strategies'])}): {', '.join(export['meta']['strategies'])}")
    print("#" * 100)
    return output_path

# ==============================================================================
#                      KJØR ALT
# ==============================================================================
def main():
    global momentum_months_lookback, corr_days_lookback, final_n_assets
    strategies_to_run = {
        'InflationCompass': {'full_name': "Varadi's Inflation Compass", 'mode': 'InflationCompass'},
        'O3': {'full_name': 'Financial Mentor Optimum3', 'mode': 'Optimum3'},
        'BAA': {'full_name': 'Bold Asset Allocation', 'mode': 'BAA'},
        'Combined': {'full_name': 'Combined BAA/O3', 'mode': 'Combined'},
        'DGA': {'full_name': 'Dynamic Growth Allocation', 'mode': 'DGA'},
        'ADM_DB': {'full_name': 'Accelerating Dual Momentum DB', 'mode': 'ADM_DB'},
        'HAA': {'full_name': 'Hybrid Asset Allocation', 'mode': 'HAA'},
        'GTAA_AG3': {'full_name': "Faber's GTAA Aggressive 3", 'mode': 'GTAA-AG3'},
        'PapaBear': {'full_name': "Livingston's Papa Bear", 'mode': 'PapaBear'},
        'EAA_Off': {'full_name': "Keller's EAA Offensive", 'mode': 'EAA-Offensive'},
    }
    all_results = {}
    print("\n\nStarter full dybdeanalyse med alle strategivarianter (inkl. Inflation Compass)...")
    for key, params in strategies_to_run.items():
        momentum_months_lookback, corr_days_lookback, final_n_assets = BASE_MOMENTUM_MONTHS_LOOKBACK, BASE_CORR_DAYS_LOOKBACK, BASE_FINAL_N_ASSETS
        
        result = run_backtest(strategy_name=params['full_name'], strategy_mode=params['mode'])
        if result is not None:
            result['full_name'] = params['full_name']
            all_results[key] = result
        else:
            print(f"ADVARSEL: Backtest for '{params['full_name']}' mislyktes og vil bli ekskludert.")
    
    if not all_results:
        print("\nIngen strategier kunne kjøres. Avslutter."); return
    
    present_detailed_reports(all_results)
    present_rolling_rank_analysis(all_results)
    present_decade_analysis(all_results)
    present_correlation_matrix(all_results)
    find_best_ensembles(all_results)
    present_summary_table(all_results)

    # Eksporterer JSON (og .js kun hvis ikke --no-js)
    export_results_to_json(all_results, benchmark_ticker, output_path=CLI_ARGS.output, write_js=not CLI_ARGS.no_js)

    if not NO_PLOT:
        present_visual_summary(all_results, benchmark_ticker)

if __name__ == '__main__':
    main()