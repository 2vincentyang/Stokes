import os
import math
from flask import Flask, request, jsonify, send_from_directory
import yfinance as yf
import pandas as pd
import numpy as np

app = Flask(__name__, static_folder='.')

# Serve frontend files
@app.route('/')
def index():
    return send_from_directory('.', 'index.html')

@app.route('/styles.css')
def styles():
    return send_from_directory('.', 'styles.css')

@app.route('/app.js')
def app_js():
    return send_from_directory('.', 'app.js')

def calculate_rsi(prices, period=14):
    """Calculate Relative Strength Index (RSI)."""
    if len(prices) < period + 1:
        return 50.0 # Default neutral
    
    delta = prices.diff()
    gain = (delta.where(delta > 0, 0)).copy()
    loss = (-delta.where(delta < 0, 0)).copy()
    
    # Calculate simple moving averages of gain/loss for the first period
    avg_gain = gain.rolling(window=period).mean()
    avg_loss = loss.rolling(window=period).mean()
    
    # Wilder's smoothing technique
    for i in range(period, len(prices)):
        avg_gain.iloc[i] = (avg_gain.iloc[i-1] * (period - 1) + gain.iloc[i]) / period
        avg_loss.iloc[i] = (avg_loss.iloc[i-1] * (period - 1) + loss.iloc[i]) / period
        
    rs = avg_gain / avg_loss
    rsi = 100 - (100 / (1 + rs))
    return rsi

def analyze_sentiment(title):
    """Simple keyword-based sentiment analyzer for stock news."""
    bullish_words = ['gain', 'rise', 'beat', 'buy', 'growth', 'positive', 'bullish', 'up', 'surge', 'jump', 'outperform', 'profit', 'highest', 'strong', 'upgrade', '上漲', '上揚', '升', '買入', '成長']
    bearish_words = ['drop', 'fall', 'miss', 'sell', 'loss', 'negative', 'bearish', 'down', 'plunge', 'slump', 'underperform', 'deficit', 'lowest', 'weak', 'downgrade', '下跌', '下挫', '跌', '賣出', '衰退']
    
    title_lower = title.lower()
    bull_count = sum(1 for w in bullish_words if w in title_lower)
    bear_count = sum(1 for w in bearish_words if w in title_lower)
    
    if bull_count > bear_count:
        return "Bullish"
    elif bear_count > bull_count:
        return "Bearish"
    else:
        return "Neutral"

@app.route('/api/stock')
def get_stock_data():
    ticker_symbol = request.args.get('ticker', '').strip().upper()
    period = request.args.get('period', '1y').strip().lower() # 1mo, 3mo, 6mo, 1y
    
    if not ticker_symbol:
        return jsonify({"error": "Stock ticker is required."}), 400
        
    try:
        # Fetch data using yfinance
        stock = yf.Ticker(ticker_symbol)
        
        # Determine interval based on period to optimize K-line count
        interval = '1d'
        if period == '1mo':
            history_period = '3mo' # Fetch extra to calculate SMAs correctly
        elif period == '3mo':
            history_period = '6mo'
        else:
            history_period = '2y' # Fetch 2 years to calculate SMA 200 correctly
            
        history = stock.history(period=history_period, interval=interval)
        
        if history.empty:
            return jsonify({"error": f"Ticker '{ticker_symbol}' not found or has no historical data."}), 404
            
        # Get general info. Fall back to metadata if yfinance .info fails
        info = {}
        try:
            info = stock.info
        except Exception:
            pass
            
        # Extract metadata from history or fallback info
        company_name = info.get('longName') or info.get('shortName') or ticker_symbol
        sector = info.get('sector', 'N/A')
        industry = info.get('industry', 'N/A')
        market_cap = info.get('marketCap')
        currency = info.get('currency', 'USD')
        
        # Calculate moving averages
        history['SMA20'] = history['Close'].rolling(window=20).mean()
        history['SMA50'] = history['Close'].rolling(window=50).mean()
        history['SMA200'] = history['Close'].rolling(window=200).mean()
        
        # Calculate RSI
        history['RSI'] = calculate_rsi(history['Close'], 14)
        
        # Calculate MACD
        history['EMA12'] = history['Close'].ewm(span=12, adjust=False).mean()
        history['EMA26'] = history['Close'].ewm(span=26, adjust=False).mean()
        history['MACD'] = history['EMA12'] - history['EMA26']
        history['Signal'] = history['MACD'].ewm(span=9, adjust=False).mean()
        history['MACD_Hist'] = history['MACD'] - history['Signal']
        
        # Filter dataframe to user's requested period
        # Map period string to approximate days
        period_days = {
            '1mo': 30,
            '3mo': 90,
            '6mo': 180,
            '1y': 365
        }
        days_to_keep = period_days.get(period, 365)
        
        # Slice DataFrame to keep only the requested period for the charts
        chart_df = history.tail(days_to_keep).copy()
        
        # Get latest data points
        latest = history.iloc[-1]
        prev_close = history.iloc[-2]['Close'] if len(history) > 1 else latest['Close']
        current_price = latest['Close']
        price_change = current_price - prev_close
        price_change_pct = (price_change / prev_close) * 100
        
        # Technical analysis calculations
        sma20_val = latest['SMA20']
        sma50_val = latest['SMA50']
        sma200_val = latest['SMA200']
        rsi_val = latest['RSI']
        macd_val = latest['MACD']
        signal_val = latest['Signal']
        macd_hist_val = latest['MACD_Hist']
        
        # Generate recommendations and checklist
        score = 0.0
        checklist = []
        
        # 1. Moving Averages Analysis
        if not pd.isna(sma50_val) and not pd.isna(sma200_val):
            if current_price > sma50_val and sma50_val > sma200_val:
                score += 2.0
                checklist.append({
                    "indicator": "Moving Averages",
                    "signal": "Bullish",
                    "details": f"Price is in a strong uptrend. Price (${current_price:.2f}) > SMA50 (${sma50_val:.2f}) > SMA200 (${sma200_val:.2f}).",
                    "status": "success"
                })
            elif current_price < sma50_val and sma50_val < sma200_val:
                score -= 2.0
                checklist.append({
                    "indicator": "Moving Averages",
                    "signal": "Bearish",
                    "details": f"Price is in a strong downtrend. Price (${current_price:.2f}) < SMA50 (${sma50_val:.2f}) < SMA200 (${sma200_val:.2f}).",
                    "status": "danger"
                })
            else:
                checklist.append({
                    "indicator": "Moving Averages",
                    "signal": "Neutral",
                    "details": f"Price is consolidating. Price is near SMA50 (${sma50_val:.2f}).",
                    "status": "warning"
                })
        else:
            checklist.append({
                "indicator": "Moving Averages",
                "signal": "Neutral",
                "details": "Insufficient historical data to compute SMA50 and SMA200.",
                "status": "neutral"
            })
            
        # Short term SMA20 check
        if not pd.isna(sma20_val):
            if current_price > sma20_val:
                score += 0.5
                checklist.append({
                    "indicator": "Short-Term Trend",
                    "signal": "Bullish",
                    "details": f"Price (${current_price:.2f}) is above short-term 20-day SMA (${sma20_val:.2f}).",
                    "status": "success"
                })
            else:
                score -= 0.5
                checklist.append({
                    "indicator": "Short-Term Trend",
                    "signal": "Bearish",
                    "details": f"Price (${current_price:.2f}) is below short-term 20-day SMA (${sma20_val:.2f}).",
                    "status": "danger"
                })
                
        # 2. RSI Analysis
        if not pd.isna(rsi_val):
            if rsi_val < 30:
                score += 2.0
                checklist.append({
                    "indicator": "RSI (14)",
                    "signal": "Oversold",
                    "details": f"RSI is {rsi_val:.1f}, indicating oversold conditions. Stock may rebound.",
                    "status": "success"
                })
            elif rsi_val > 70:
                score -= 2.0
                checklist.append({
                    "indicator": "RSI (14)",
                    "signal": "Overbought",
                    "details": f"RSI is {rsi_val:.1f}, indicating overbought conditions. Stock may correct downward.",
                    "status": "danger"
                })
            elif 30 <= rsi_val <= 50:
                score += 0.2
                checklist.append({
                    "indicator": "RSI (14)",
                    "signal": "Neutral-Bullish",
                    "details": f"RSI is {rsi_val:.1f}. Neutral momentum, slightly room to run.",
                    "status": "success"
                })
            else: # 50 to 70
                score -= 0.2
                checklist.append({
                    "indicator": "RSI (14)",
                    "signal": "Neutral-Bearish",
                    "details": f"RSI is {rsi_val:.1f}. Moderately high momentum, approaching overbought.",
                    "status": "warning"
                })
        else:
            checklist.append({
                "indicator": "RSI (14)",
                "signal": "Neutral",
                "details": "Insufficient data to calculate RSI.",
                "status": "neutral"
            })
            
        # 3. MACD Analysis
        if not pd.isna(macd_val) and not pd.isna(signal_val):
            if macd_val > signal_val and macd_hist_val > 0:
                score += 1.5
                checklist.append({
                    "indicator": "MACD",
                    "signal": "Bullish",
                    "details": f"MACD line ({macd_val:.2f}) is above Signal line ({signal_val:.2f}). Bullish crossover.",
                    "status": "success"
                })
            elif macd_val < signal_val and macd_hist_val < 0:
                score -= 1.5
                checklist.append({
                    "indicator": "MACD",
                    "signal": "Bearish",
                    "details": f"MACD line ({macd_val:.2f}) is below Signal line ({signal_val:.2f}). Bearish crossover.",
                    "status": "danger"
                })
            else:
                checklist.append({
                    "indicator": "MACD",
                    "signal": "Neutral",
                    "details": f"MACD line is converging with the Signal line.",
                    "status": "warning"
                })
        else:
            checklist.append({
                "indicator": "MACD",
                "signal": "Neutral",
                "details": "Insufficient data to calculate MACD.",
                "status": "neutral"
            })
            
        # Calculate short-term score
        st_score = 0.0
        if not pd.isna(sma20_val):
            st_score += 1.0 if current_price > sma20_val else -1.0
        if not pd.isna(rsi_val):
            if rsi_val < 30:
                st_score += 2.0
            elif rsi_val > 70:
                st_score -= 2.0
            elif 30 <= rsi_val <= 50:
                st_score += 0.5
            else:
                st_score -= 0.5
        if not pd.isna(macd_val) and not pd.isna(signal_val):
            st_score += 1.5 if macd_val > signal_val else -1.5

        if st_score >= 1.0:
            short_term_rec = "Buy"
            short_term_badge = "success-light"
        elif st_score <= -1.0:
            short_term_rec = "Sell"
            short_term_badge = "danger-light"
        else:
            short_term_rec = "Hold"
            short_term_badge = "warning"

        # Calculate long-term score
        lt_score = 0.0
        if not pd.isna(sma50_val) and not pd.isna(sma200_val):
            if current_price > sma50_val and sma50_val > sma200_val:
                lt_score += 2.0
            elif current_price < sma50_val and sma50_val < sma200_val:
                lt_score -= 2.0
            elif current_price > sma200_val:
                lt_score += 0.5
            else:
                lt_score -= 0.5
        
        if lt_score >= 1.0:
            long_term_rec = "Buy"
            long_term_badge = "success-light"
        elif lt_score <= -1.0:
            long_term_rec = "Sell"
            long_term_badge = "danger-light"
        else:
            long_term_rec = "Hold"
            long_term_badge = "warning"

        # Map score to overall recommendation
        if score >= 2.0:
            recommendation = "Strong Buy"
            recommendation_color = "var(--color-success-glow)"
            recommendation_badge = "success"
        elif 0.5 <= score < 2.0:
            recommendation = "Buy"
            recommendation_color = "var(--color-success)"
            recommendation_badge = "success-light"
        elif -0.5 < score < 0.5:
            recommendation = "Hold"
            recommendation_color = "var(--color-warning)"
            recommendation_badge = "warning"
        elif -2.0 < score <= -0.5:
            recommendation = "Sell"
            recommendation_color = "var(--color-danger)"
            recommendation_badge = "danger-light"
        else:
            recommendation = "Strong Sell"
            recommendation_color = "var(--color-danger-glow)"
            recommendation_badge = "danger"

        # Prepare K-line data for Frontend TradingView Lightweight Charts
        kline_data = []
        for idx, row in chart_df.iterrows():
            # Format time correctly for lightweight charts: timestamp or 'YYYY-MM-DD'
            time_str = idx.strftime('%Y-%m-%d')
            
            # Replace NaNs with None/null for JSON compatibility
            sma20 = float(row['SMA20']) if not pd.isna(row['SMA20']) else None
            sma50 = float(row['SMA50']) if not pd.isna(row['SMA50']) else None
            sma200 = float(row['SMA200']) if not pd.isna(row['SMA200']) else None
            
            kline_data.append({
                "time": time_str,
                "open": float(row['Open']),
                "high": float(row['High']),
                "low": float(row['Low']),
                "close": float(row['Close']),
                "volume": int(row['Volume']),
                "sma20": sma20,
                "sma50": sma50,
                "sma200": sma200
            })
            
        # Fetch news
        news_list = []
        try:
            news = stock.news
            if news:
                for item in news[:8]: # Get up to 8 news articles
                    content = item.get('content', item)
                    title = content.get('title', '')
                    if not title:
                        continue
                    
                    provider = content.get('provider', {})
                    if isinstance(provider, dict):
                        publisher = provider.get('displayName', 'Unknown')
                    else:
                        publisher = content.get('publisher', 'Unknown')
                        
                    canonical_url = content.get('canonicalUrl', {})
                    if isinstance(canonical_url, dict):
                        link = canonical_url.get('url', '#')
                    else:
                        link = content.get('link', '#')
                        
                    pub_date = content.get('pubDate')
                    if pub_date:
                        try:
                            time_formatted = pd.to_datetime(pub_date).strftime('%Y-%m-%d %H:%M')
                        except:
                            time_formatted = ""
                    else:
                        pub_time = content.get('providerPublishTime')
                        if pub_time:
                            time_formatted = pd.to_datetime(pub_time, unit='s').strftime('%Y-%m-%d %H:%M')
                        else:
                            time_formatted = ""
                    
                    news_list.append({
                        "title": title,
                        "publisher": publisher,
                        "link": link,
                        "time": time_formatted,
                        "sentiment": analyze_sentiment(title)
                    })
        except Exception as ex:
            print("News error:", ex)
            
        # 4. Monte Carlo Simulation for future 30 days
        mc_sample = history['Close'].tail(252)
        if len(mc_sample) > 10:
            log_returns = np.log(mc_sample / mc_sample.shift(1)).dropna()
            mu = log_returns.mean()
            var = log_returns.var()
            drift = mu - (0.5 * var)
            volatility = log_returns.std()
            
            num_days = 30
            num_simulations = 500
            
            # Generate random paths
            daily_returns = np.exp(drift + volatility * np.random.normal(0, 1, size=(num_days, num_simulations)))
            sim_paths = np.zeros((num_days, num_simulations))
            sim_paths[0] = current_price * daily_returns[0]
            for t in range(1, num_days):
                sim_paths[t] = sim_paths[t-1] * daily_returns[t]
                
            predictions = []
            for t in range(num_days):
                day_prices = sim_paths[t]
                predictions.append({
                    "day": t + 1,
                    "mean": float(np.mean(day_prices)),
                    "p10": float(np.percentile(day_prices, 10)),
                    "p90": float(np.percentile(day_prices, 90))
                })
                
            p10_final = float(np.percentile(sim_paths[-1], 10))
            p90_final = float(np.percentile(sim_paths[-1], 90))
            mean_final = float(np.mean(sim_paths[-1]))
            prob_up = float(np.mean(sim_paths[-1] > current_price) * 100)
        else:
            predictions = []
            p10_final = current_price
            p90_final = current_price
            mean_final = current_price
            prob_up = 50.0

        return jsonify({
            "ticker": ticker_symbol,
            "companyName": company_name,
            "sector": sector,
            "industry": industry,
            "currency": currency,
            "marketCap": float(market_cap) if market_cap else None,
            "currentPrice": float(current_price),
            "priceChange": float(price_change),
            "priceChangePercent": float(price_change_pct),
            "prevClose": float(prev_close),
            "open": float(latest['Open']),
            "high": float(latest['High']),
            "low": float(latest['Low']),
            "volume": int(latest['Volume']),
            "rsi": float(rsi_val) if not pd.isna(rsi_val) else None,
            "macd": float(macd_val) if not pd.isna(macd_val) else None,
            "macdSignal": float(signal_val) if not pd.isna(signal_val) else None,
            "macdHist": float(macd_hist_val) if not pd.isna(macd_hist_val) else None,
            "recommendation": recommendation,
            "recommendationColor": recommendation_color,
            "recommendationBadge": recommendation_badge,
            "shortTermRec": short_term_rec,
            "shortTermBadge": short_term_badge,
            "longTermRec": long_term_rec,
            "longTermBadge": long_term_badge,
            "score": score,
            "checklist": checklist,
            "chartData": kline_data,
            "news": news_list,
            "predictions": predictions,
            "predP10": p10_final,
            "predP90": p90_final,
            "predMean": mean_final,
            "predProbUp": prob_up
        })
        
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({"error": f"An error occurred while fetching stock data: {str(e)}"}), 500

if __name__ == '__main__':
    # Get port from environment or default to 5001
    port = int(os.environ.get('PORT', 5001))
    print(f"Starting server on http://localhost:{port}")
    app.run(host='0.0.0.0', port=port, debug=True)
