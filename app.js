// Global application state
let currentTicker = '';
let currentPeriod = '1y';
let chartInstance = null;
let candleSeries = null;
let sma20Series = null;
let sma50Series = null;
let sma200Series = null;
let volumeSeries = null;
let maVisible = true;
let chartDataCache = null;

// Prediction chart globals
let predictionChartInstance = null;
let predP10Series = null;
let predMeanSeries = null;
let predP90Series = null;

// Initialize Lucide icons
function updateIcons() {
    if (window.lucide) {
        window.lucide.createIcons();
    }
}

// Watchlist management
let watchlist = [];

function loadWatchlist() {
    const saved = localStorage.getItem('stokes_watchlist');
    if (saved) {
        try {
            watchlist = JSON.parse(saved);
        } catch (e) {
            watchlist = ['AAPL', 'TSLA', 'NVDA', '2330.TW'];
        }
    } else {
        watchlist = ['AAPL', 'TSLA', 'NVDA', '2330.TW'];
        saveWatchlist();
    }
    renderWatchlist();
}

function saveWatchlist() {
    localStorage.setItem('stokes_watchlist', JSON.stringify(watchlist));
}

function renderWatchlist() {
    const container = document.getElementById('watchlist-bar');
    container.innerHTML = '';
    
    watchlist.forEach(ticker => {
        const item = document.createElement('div');
        item.className = `watchlist-item ${ticker === currentTicker ? 'active' : ''}`;
        
        // Click to search
        item.addEventListener('click', (e) => {
            if (e.target.closest('.watchlist-delete-btn')) return;
            quickSearch(ticker);
        });
        
        const label = document.createElement('span');
        label.textContent = ticker;
        
        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'watchlist-delete-btn';
        deleteBtn.innerHTML = '×';
        deleteBtn.title = '從自選移除';
        deleteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            removeFromWatchlist(ticker);
        });
        
        item.appendChild(label);
        item.appendChild(deleteBtn);
        container.appendChild(item);
    });
    
    // Add custom button to add current to watchlist
    if (currentTicker && !watchlist.includes(currentTicker)) {
        const addBtn = document.createElement('div');
        addBtn.className = 'watchlist-item watchlist-add';
        addBtn.innerHTML = `<i data-lucide="plus" width="12" height="12"></i> <span>新增 ${currentTicker}</span>`;
        addBtn.addEventListener('click', () => addToWatchlist(currentTicker));
        container.appendChild(addBtn);
    }
    
    updateIcons();
}

function addToWatchlist(ticker) {
    if (!watchlist.includes(ticker)) {
        watchlist.push(ticker);
        saveWatchlist();
        renderWatchlist();
        updateWatchlistToggleBtn();
    }
}

function removeFromWatchlist(ticker) {
    watchlist = watchlist.filter(t => t !== ticker);
    saveWatchlist();
    renderWatchlist();
    updateWatchlistToggleBtn();
}

function updateWatchlistToggleBtn() {
    const btn = document.getElementById('watchlist-toggle-btn');
    const text = document.getElementById('watchlist-toggle-text');
    
    if (!btn || !text || !currentTicker) return;
    
    if (watchlist.includes(currentTicker)) {
        btn.innerHTML = '<i data-lucide="star-off" width="16" height="16"></i> <span>移除自選</span>';
        btn.style.borderColor = 'var(--color-danger)';
        btn.style.color = 'var(--color-danger)';
    } else {
        btn.innerHTML = '<i data-lucide="star" width="16" height="16"></i> <span>加入自選</span>';
        btn.style.borderColor = 'var(--color-glass-border)';
        btn.style.color = 'var(--text-primary)';
    }
    updateIcons();
}

// Fetch stock data
async function fetchStock(ticker, period) {
    showLoading(true);
    hideError();
    
    try {
        const response = await fetch(`/api/stock?ticker=${encodeURIComponent(ticker)}&period=${period}`);
        const data = await response.json();
        
        if (!response.ok) {
            throw new Error(data.error || '無法取得股票數據');
        }
        
        displayStockData(data);
        currentTicker = data.ticker;
        currentPeriod = period;
        
        // Update watchlist active status
        renderWatchlist();
        updateWatchlistToggleBtn();
        
        // Hide welcome and show dashboard
        document.getElementById('welcome-view').classList.add('hidden');
        document.getElementById('dashboard-content').classList.remove('hidden');
        
        // Render Chart
        renderChart(data.chartData);
        
        // Calculate PnL hold simulation
        calculateSimulation();
        
        // Render Future Prediction Chart
        renderPredictionChart(data.predictions, data.currency);
        
    } catch (err) {
        showError(err.message);
        console.error(err);
    } finally {
        showLoading(false);
    }
}

// Render data properties to UI
function displayStockData(data) {
    // Info headers
    document.getElementById('info-name').textContent = data.companyName;
    document.getElementById('info-ticker').textContent = data.ticker;
    document.getElementById('info-sector').textContent = data.sector;
    document.getElementById('info-industry').textContent = data.industry;
    document.getElementById('info-currency').textContent = data.currency;
    
    // Price details
    const priceFormatted = formatCurrency(data.currentPrice, data.currency);
    document.getElementById('info-price').textContent = priceFormatted;
    
    const changeVal = data.priceChange;
    const changePct = data.priceChangePercent;
    const changeContainer = document.getElementById('info-change');
    
    let changeText = `${changeVal >= 0 ? '+' : ''}${changeVal.toFixed(2)} (${changeVal >= 0 ? '+' : ''}${changePct.toFixed(2)}%)`;
    let changeClass = 'price-change ';
    let changeIcon = 'trending-up';
    
    if (changeVal > 0) {
        changeClass += 'up';
        changeIcon = 'trending-up';
    } else if (changeVal < 0) {
        changeClass += 'down';
        changeIcon = 'trending-down';
    } else {
        changeClass += 'neutral';
        changeIcon = 'minus';
    }
    
    changeContainer.className = changeClass;
    changeContainer.innerHTML = `<i data-lucide="${changeIcon}" width="16" height="16"></i> <span>${changeText}</span>`;
    
    // Recommendation badge
    const recBadge = document.getElementById('rec-badge');
    const recText = document.getElementById('rec-text');
    
    recBadge.className = `rec-badge ${data.recommendationBadge}`;
    recText.textContent = data.recommendation;
    
    // Short-term and Long-term recommendations
    const recShortTerm = document.getElementById('rec-short-term');
    const recLongTerm = document.getElementById('rec-long-term');
    
    if (recShortTerm && data.shortTermRec) {
        recShortTerm.textContent = data.shortTermRec === 'Buy' ? '買入' : data.shortTermRec === 'Sell' ? '賣出' : '持股';
        let badgeClass = 'signal-badge ';
        if (data.shortTermRec === 'Buy') badgeClass += 'success';
        else if (data.shortTermRec === 'Sell') badgeClass += 'danger';
        else badgeClass += 'warning';
        recShortTerm.className = badgeClass;
    }
    
    if (recLongTerm && data.longTermRec) {
        recLongTerm.textContent = data.longTermRec === 'Buy' ? '買入' : data.longTermRec === 'Sell' ? '賣出' : '持股';
        let badgeClass = 'signal-badge ';
        if (data.longTermRec === 'Buy') badgeClass += 'success';
        else if (data.longTermRec === 'Sell') badgeClass += 'danger';
        else badgeClass += 'warning';
        recLongTerm.className = badgeClass;
    }
    
    // Key Stats Grid
    document.getElementById('stat-open').textContent = formatCurrency(data.open, data.currency);
    document.getElementById('stat-prev-close').textContent = formatCurrency(data.prevClose, data.currency);
    document.getElementById('stat-high').textContent = formatCurrency(data.high, data.currency);
    document.getElementById('stat-low').textContent = formatCurrency(data.low, data.currency);
    document.getElementById('stat-volume').textContent = data.volume.toLocaleString();
    document.getElementById('stat-market-cap').textContent = formatMarketCap(data.marketCap, data.currency);
    
    // Technical Indicator calculations: RSI pointer
    const rsiVal = data.rsi;
    const rsiPointer = document.getElementById('rsi-pointer');
    const rsiValueDisplay = document.getElementById('rsi-value');
    const rsiStatus = document.getElementById('rsi-status');
    
    if (rsiVal !== null) {
        rsiValueDisplay.textContent = rsiVal.toFixed(1);
        rsiPointer.style.left = `${rsiVal}%`;
        
        let rsiClass = 'signal-badge ';
        let rsiText = '中性';
        
        if (rsiVal < 30) {
            rsiClass += 'success';
            rsiText = '超賣 (買入訊號)';
        } else if (rsiVal > 70) {
            rsiClass += 'danger';
            rsiText = '超買 (賣出訊號)';
        } else {
            rsiClass += 'neutral';
            rsiText = '中性';
        }
        rsiStatus.className = rsiClass;
        rsiStatus.textContent = rsiText;
    } else {
        rsiValueDisplay.textContent = 'N/A';
        rsiPointer.style.left = '50%';
        rsiStatus.className = 'signal-badge neutral';
        rsiStatus.textContent = '無數據';
    }
    
    // MACD dynamic widget
    const macdVal = data.macd;
    const signalVal = data.macdSignal;
    const macdHistVal = data.macdHist;
    
    const macdDif = document.getElementById('macd-dif');
    const macdDea = document.getElementById('macd-dea');
    const macdHist = document.getElementById('macd-hist');
    const macdStatus = document.getElementById('macd-status');
    
    if (macdVal !== null && signalVal !== null) {
        macdDif.textContent = macdVal.toFixed(2);
        macdDea.textContent = signalVal.toFixed(2);
        macdHist.textContent = `柱狀值: ${macdHistVal.toFixed(2)}`;
        
        let macdClass = 'signal-badge ';
        let macdText = '中性';
        
        if (macdVal > signalVal) {
            macdClass += 'success';
            macdText = '黃金交叉 (看多)';
        } else {
            macdClass += 'danger';
            macdText = '死亡交叉 (看空)';
        }
        macdStatus.className = macdClass;
        macdStatus.textContent = macdText;
        
        // Render dynamic MACD hist mini visual bars
        renderMacdHistBars(data.chartData);
    } else {
        macdDif.textContent = 'N/A';
        macdDea.textContent = 'N/A';
        macdHist.textContent = '柱狀值: N/A';
        macdStatus.className = 'signal-badge neutral';
        macdStatus.textContent = '無數據';
    }
    
    // Technical Recommendation Checklist
    const checklistContainer = document.getElementById('checklist-items');
    checklistContainer.innerHTML = '';
    
    data.checklist.forEach(item => {
        const row = document.createElement('div');
        row.className = `checklist-item-row ${item.status}`;
        
        let iconName = 'help-circle';
        if (item.status === 'success') iconName = 'check-circle2';
        if (item.status === 'danger') iconName = 'x-circle';
        if (item.status === 'warning') iconName = 'alert-circle';
        
        row.innerHTML = `
            <i data-lucide="${iconName}" class="checklist-icon" width="20" height="20"></i>
            <div class="checklist-content">
                <div class="checklist-title">
                    <span>${item.indicator}</span>
                    <span class="signal-badge">${item.signal}</span>
                </div>
                <div class="checklist-desc">${item.details}</div>
            </div>
        `;
        checklistContainer.appendChild(row);
    });
    
    // News Render
    const newsContainer = document.getElementById('news-items');
    newsContainer.innerHTML = '';
    
    if (data.news && data.news.length > 0) {
        data.news.forEach(item => {
            const article = document.createElement('div');
            article.className = 'news-item';
            
            let sentimentClass = 'sentiment-indicator ';
            let sentimentLabel = '中性';
            if (item.sentiment === 'Bullish') {
                sentimentClass += 'bullish';
                sentimentLabel = '看多';
            } else if (item.sentiment === 'Bearish') {
                sentimentClass += 'bearish';
                sentimentLabel = '看空';
            } else {
                sentimentClass += 'neutral';
                sentimentLabel = '中性';
            }
            
            article.innerHTML = `
                <div class="news-header-meta">
                    <span class="news-publisher">${item.publisher}</span>
                    <span class="news-time">${item.time}</span>
                </div>
                <a href="${item.link}" target="_blank" class="news-title">${item.title}</a>
                <span class="${sentimentClass}">${sentimentLabel}</span>
            `;
            newsContainer.appendChild(article);
        });
    } else {
        newsContainer.innerHTML = '<div class="stock-subtitle" style="text-align: center; padding: 2rem 0;">目前無相關新聞</div>';
    }
    
    // Monte Carlo Predictions stats
    const predProbUp = document.getElementById('pred-prob-up');
    const predP10 = document.getElementById('pred-p10');
    const predMean = document.getElementById('pred-mean');
    const predP90 = document.getElementById('pred-p90');

    if (predProbUp && data.predProbUp !== undefined) {
        predProbUp.textContent = `${data.predProbUp.toFixed(1)}%`;
        predProbUp.className = data.predProbUp >= 50 ? 'success-text' : 'danger-text';
    }
    if (predP10 && data.predP10 !== undefined) {
        predP10.textContent = formatCurrency(data.predP10, data.currency);
    }
    if (predMean && data.predMean !== undefined) {
        predMean.textContent = formatCurrency(data.predMean, data.currency);
    }
    if (predP90 && data.predP90 !== undefined) {
        predP90.textContent = formatCurrency(data.predP90, data.currency);
    }
    
    updateIcons();
}

function renderMacdHistBars(chartData) {
    const container = document.getElementById('macd-bars');
    container.innerHTML = '';
    
    // Take the last 15 days data points for visual trends
    const recent = chartData.slice(-15);
    if (recent.length === 0) return;
    
    // Find absolute maximum histogram value to normalize height
    const maxVal = Math.max(...recent.map(d => Math.abs(d.macdHist || 0))) || 1.0;
    
    recent.forEach(d => {
        const val = d.macdHist || 0;
        const normalizedHeight = Math.max(5, (Math.abs(val) / maxVal) * 25); // cap at 25px height
        
        const bar = document.createElement('div');
        bar.className = `macd-bar ${val >= 0 ? 'positive' : 'negative'}`;
        bar.style.height = `${normalizedHeight}px`;
        bar.title = `MACD Hist: ${val.toFixed(2)}`;
        
        container.appendChild(bar);
    });
}

// Render TradingView Candlestick Chart
function renderChart(data) {
    const chartContainer = document.getElementById('chart-viewport');
    
    // Destroy previous chart if it exists
    if (chartInstance) {
        chartInstance.remove();
        chartInstance = null;
    }
    
    chartContainer.innerHTML = '';
    chartDataCache = data;
    
    // Create new chart instance
    chartInstance = LightweightCharts.createChart(chartContainer, {
        layout: {
            background: { type: 'solid', color: 'transparent' },
            textColor: '#94a3b8',
            fontSize: 11,
            fontFamily: 'Plus Jakarta Sans'
        },
        grid: {
            vertLines: { color: 'rgba(255, 255, 255, 0.04)' },
            horzLines: { color: 'rgba(255, 255, 255, 0.04)' }
        },
        crosshair: {
            mode: LightweightCharts.CrosshairMode.Normal,
            vertLine: {
                color: 'rgba(124, 77, 255, 0.4)',
                width: 1,
                style: 3, // dashed
                labelBackgroundColor: '#7c4dff'
            },
            horzLine: {
                color: 'rgba(124, 77, 255, 0.4)',
                width: 1,
                style: 3,
                labelBackgroundColor: '#7c4dff'
            }
        },
        timeScale: {
            borderColor: 'rgba(255, 255, 255, 0.08)',
            timeVisible: false,
            rightOffset: 5
        },
        rightPriceScale: {
            borderColor: 'rgba(255, 255, 255, 0.08)'
        }
    });

    // Create Candlestick series
    candleSeries = chartInstance.addCandlestickSeries({
        upColor: '#00e676',
        downColor: '#ff1744',
        borderUpColor: '#00e676',
        borderDownColor: '#ff1744',
        wickUpColor: '#00e676',
        wickDownColor: '#ff1744'
    });

    // Map K-line data coordinates
    const mainData = data.map(d => ({
        time: d.time,
        open: d.open,
        high: d.high,
        low: d.low,
        close: d.close
    }));
    candleSeries.setData(mainData);

    // Create SMA Overlays
    sma20Series = chartInstance.addLineSeries({
        color: '#7c4dff',
        lineWidth: 1.5,
        title: 'SMA 20',
        visible: maVisible
    });
    const sma20Data = data
        .filter(d => d.sma20 !== null)
        .map(d => ({ time: d.time, value: d.sma20 }));
    sma20Series.setData(sma20Data);

    sma50Series = chartInstance.addLineSeries({
        color: '#00e5ff',
        lineWidth: 1.5,
        title: 'SMA 50',
        visible: maVisible
    });
    const sma50Data = data
        .filter(d => d.sma50 !== null)
        .map(d => ({ time: d.time, value: d.sma50 }));
    sma50Series.setData(sma50Data);

    sma200Series = chartInstance.addLineSeries({
        color: '#f43f5e',
        lineWidth: 1.5,
        title: 'SMA 200',
        visible: maVisible
    });
    const sma200Data = data
        .filter(d => d.sma200 !== null)
        .map(d => ({ time: d.time, value: d.sma200 }));
    sma200Series.setData(sma200Data);

    // Add Volume histogram overlay at the bottom pane
    volumeSeries = chartInstance.addHistogramSeries({
        priceFormat: { type: 'volume' },
        priceScaleId: '', // Overlay series
        visible: true
    });
    
    // Scale Volume to take up the bottom 20%
    volumeSeries.priceScale().applyOptions({
        scaleMargins: {
            top: 0.8,
            bottom: 0
        }
    });

    const volumeData = data.map(d => ({
        time: d.time,
        value: d.volume,
        color: d.close >= d.open ? 'rgba(0, 230, 118, 0.25)' : 'rgba(255, 23, 68, 0.25)'
    }));
    volumeSeries.setData(volumeData);

    // Fit chart viewport content
    chartInstance.timeScale().fitContent();

    // Resize observer to handle responsiveness dynamically
    const resizeObserver = new ResizeObserver(entries => {
        if (entries.length === 0 || !chartInstance) return;
        const { width, height } = entries[0].contentRect;
        chartInstance.resize(width, height);
        chartInstance.timeScale().fitContent();
    });
    resizeObserver.observe(chartContainer);
}

// Render Monte Carlo Future Price Simulation Line Chart
function renderPredictionChart(predictions, currency) {
    const container = document.getElementById('prediction-chart-viewport');
    if (!container) return;

    // Destroy previous chart if it exists
    if (predictionChartInstance) {
        predictionChartInstance.remove();
        predictionChartInstance = null;
    }

    container.innerHTML = '';

    if (!predictions || predictions.length === 0 || !chartDataCache || chartDataCache.length === 0) {
        return;
    }

    // Create new chart instance
    predictionChartInstance = LightweightCharts.createChart(container, {
        layout: {
            background: { type: 'solid', color: 'transparent' },
            textColor: '#94a3b8',
            fontSize: 10,
            fontFamily: 'Inter, system-ui, sans-serif'
        },
        grid: {
            vertLines: { color: 'rgba(255, 255, 255, 0.02)' },
            horzLines: { color: 'rgba(255, 255, 255, 0.02)' }
        },
        crosshair: {
            mode: LightweightCharts.CrosshairMode.Normal,
        },
        rightPriceScale: {
            borderColor: 'rgba(255, 255, 255, 0.05)',
        },
        timeScale: {
            borderColor: 'rgba(255, 255, 255, 0.05)',
        }
    });

    // Add three line series
    predP90Series = predictionChartInstance.addLineSeries({
        color: '#00e676',
        lineWidth: 1.5,
        lineStyle: LightweightCharts.LineStyle.Dashed,
        title: '樂觀 (P90)'
    });

    predMeanSeries = predictionChartInstance.addLineSeries({
        color: '#00b0ff',
        lineWidth: 3,
        title: '預期均值 (Mean)'
    });

    predP10Series = predictionChartInstance.addLineSeries({
        color: '#ff1744',
        lineWidth: 1.5,
        lineStyle: LightweightCharts.LineStyle.Dashed,
        title: '悲觀 (P10)'
    });

    // Map timestamps from last historical day
    const lastDateStr = chartDataCache[chartDataCache.length - 1].time;
    const lastDate = new Date(lastDateStr);

    const p10Data = [];
    const meanData = [];
    const p90Data = [];

    let currentDate = new Date(lastDate);
    predictions.forEach(p => {
        currentDate.setDate(currentDate.getDate() + 1);
        const timeStr = currentDate.toISOString().split('T')[0];

        p10Data.push({ time: timeStr, value: p.p10 });
        meanData.push({ time: timeStr, value: p.mean });
        p90Data.push({ time: timeStr, value: p.p90 });
    });

    predP10Series.setData(p10Data);
    predMeanSeries.setData(meanData);
    predP90Series.setData(p90Data);

    predictionChartInstance.timeScale().fitContent();

    // Resize observer to handle responsiveness dynamically
    const resizeObserver = new ResizeObserver(entries => {
        if (entries.length === 0 || !predictionChartInstance) return;
        const { width, height } = entries[0].contentRect;
        predictionChartInstance.resize(width, height);
        predictionChartInstance.timeScale().fitContent();
    });
    resizeObserver.observe(container);
}

// Helpers
function formatCurrency(val, currency = 'USD') {
    if (val === undefined || val === null) return 'N/A';
    return new Intl.NumberFormat('zh-TW', {
        style: 'currency',
        currency: currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(val);
}

function formatMarketCap(val, currency = 'USD') {
    if (!val) return 'N/A';
    
    const unit = val >= 1e12 ? '兆' : val >= 1e8 ? '億' : '元';
    const divider = val >= 1e12 ? 1e12 : val >= 1e8 ? 1e8 : 1;
    const count = val / divider;
    
    return `${count.toFixed(2)}${unit} (${currency})`;
}

function showLoading(show) {
    const loader = document.getElementById('loading-overlay');
    if (show) {
        loader.classList.add('active');
    } else {
        loader.classList.remove('active');
    }
}

function showError(text) {
    const errorContainer = document.getElementById('error-container');
    const errorText = document.getElementById('error-text');
    errorText.textContent = text;
    errorContainer.classList.remove('hidden');
    
    // Scroll error into view
    errorContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function hideError() {
    document.getElementById('error-container').classList.add('hidden');
}

function quickSearch(ticker) {
    document.getElementById('search-input').value = ticker;
    fetchStock(ticker, currentPeriod);
}

// User Profile management
function loadUserProfile() {
    const nameSpan = document.getElementById('user-name');
    const avatarDiv = document.getElementById('user-avatar');
    
    if (!nameSpan || !avatarDiv) return;
    
    // Load from localStorage or default to 'Vincent'
    let username = localStorage.getItem('stokes_username') || 'Vincent';
    nameSpan.textContent = username;
    avatarDiv.textContent = username.charAt(0).toUpperCase();
    
    // Event listener when user finishes editing the name
    nameSpan.addEventListener('blur', () => {
        let newName = nameSpan.textContent.trim();
        if (!newName) {
            newName = 'Vincent';
            nameSpan.textContent = newName;
        }
        localStorage.setItem('stokes_username', newName);
        avatarDiv.textContent = newName.charAt(0).toUpperCase();
    });
    
    // Handle Enter key on contenteditable
    nameSpan.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            nameSpan.blur();
        }
    });
}

// Holding PnL backtesting simulation
function calculateSimulation() {
    if (!chartDataCache || chartDataCache.length === 0) return;
    
    const principalInput = document.getElementById('sim-principal');
    const principal = parseFloat(principalInput.value) || 10000;
    
    const currency = document.getElementById('info-currency').textContent || 'USD';
    const currencyLabel = document.getElementById('sim-currency-label');
    if (currencyLabel) {
        currencyLabel.textContent = currency;
    }
    
    const currentClose = chartDataCache[chartDataCache.length - 1].close;
    
    // Short-term: 20 trading days ago
    const stIndex = Math.max(0, chartDataCache.length - 21);
    const stClose = chartDataCache[stIndex].close;
    const stRoi = ((currentClose - stClose) / stClose) * 100;
    const stPnl = principal * (stRoi / 100);
    
    // Long-term: the start of chartDataCache (which is 1 year ago for period=1y, or whatever period is chosen)
    const ltIndex = 0;
    const ltClose = chartDataCache[ltIndex].close;
    const ltRoi = ((currentClose - ltClose) / ltClose) * 100;
    const ltPnl = principal * (ltRoi / 100);
    
    // Format profit/loss text helper
    const formatSimPnl = (val) => {
        const sign = val >= 0 ? '+' : '-';
        return `模擬損益: ${sign}${formatCurrency(Math.abs(val), currency)}`;
    };

    // Render Short-Term PnL
    const stRoiEl = document.getElementById('sim-st-roi');
    const stPnlEl = document.getElementById('sim-st-pnl');
    if (stRoiEl && stPnlEl) {
        stRoiEl.textContent = `${stRoi >= 0 ? '+' : ''}${stRoi.toFixed(2)}%`;
        stRoiEl.className = `sim-roi ${stRoi >= 0 ? 'up' : 'down'}`;
        stPnlEl.textContent = formatSimPnl(stPnl);
        stPnlEl.style.color = stPnl >= 0 ? 'var(--color-success)' : 'var(--color-danger)';
        document.getElementById('sim-st-price-old').textContent = formatCurrency(stClose, currency);
        document.getElementById('sim-st-price-new').textContent = formatCurrency(currentClose, currency);
    }
    
    // Render Long-Term PnL
    const ltRoiEl = document.getElementById('sim-lt-roi');
    const ltPnlEl = document.getElementById('sim-lt-pnl');
    if (ltRoiEl && ltPnlEl) {
        ltRoiEl.textContent = `${ltRoi >= 0 ? '+' : ''}${ltRoi.toFixed(2)}%`;
        ltRoiEl.className = `sim-roi ${ltRoi >= 0 ? 'up' : 'down'}`;
        ltPnlEl.textContent = formatSimPnl(ltPnl);
        ltPnlEl.style.color = ltPnl >= 0 ? 'var(--color-success)' : 'var(--color-danger)';
        document.getElementById('sim-lt-price-old').textContent = formatCurrency(ltClose, currency);
        document.getElementById('sim-lt-price-new').textContent = formatCurrency(currentClose, currency);
    }
}

// Setup Event Listeners
document.addEventListener('DOMContentLoaded', () => {
    // Load user profile
    loadUserProfile();

    // Load search bar history watchlist
    loadWatchlist();
    
    // Search Form Submit
    const form = document.getElementById('search-form');
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = document.getElementById('search-input').value.trim();
        if (input) {
            fetchStock(input, currentPeriod);
        }
    });

    // Timeframe selector click handlers
    const tfButtons = document.querySelectorAll('.timeframe-btn');
    tfButtons.forEach(btn => {
        btn.addEventListener('click', (e) => {
            tfButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            const newPeriod = btn.getAttribute('data-period');
            if (currentTicker && newPeriod !== currentPeriod) {
                fetchStock(currentTicker, newPeriod);
            }
        });
    });

    // Toggle MA line series
    const toggleMaBtn = document.getElementById('toggle-ma-btn');
    toggleMaBtn.addEventListener('click', () => {
        maVisible = !maVisible;
        if (sma20Series && sma50Series && sma200Series) {
            sma20Series.applyOptions({ visible: maVisible });
            sma50Series.applyOptions({ visible: maVisible });
            sma200Series.applyOptions({ visible: maVisible });
        }
        toggleMaBtn.textContent = maVisible ? '隱藏均線' : '顯示均線';
    });

    // Watchlist Add/Remove toggle click
    const watchlistToggleBtn = document.getElementById('watchlist-toggle-btn');
    watchlistToggleBtn.addEventListener('click', () => {
        if (!currentTicker) return;
        if (watchlist.includes(currentTicker)) {
            removeFromWatchlist(currentTicker);
        } else {
            addToWatchlist(currentTicker);
        }
    });

    // Holding simulator input change
    const simPrincipalInput = document.getElementById('sim-principal');
    if (simPrincipalInput) {
        simPrincipalInput.addEventListener('input', calculateSimulation);
    }

    updateIcons();
});
