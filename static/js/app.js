/* ============================================================
   公募基金可视化平台 - 前端主逻辑
   ============================================================ */

(function () {
    'use strict';

    // ---- 状态 ----
    let currentFund = null;   // { FUND_CODE, FUND_SHORT_NAME, FUND_TYPE_PAR, ... }
    let currentIndex = null;  // { IND_CODE, IND_SHORT_NAME, ... }
    const charts = {};

    // ---- DOM ----
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    const searchInput = $('#searchInput');
    const searchBtn = $('#searchBtn');
    const searchResults = $('#searchResults');
    const fundOverview = $('#fundOverview');
    const chartSection = $('#chartSection');
    const emptyState = $('#emptyState');
    const loadingOverlay = $('#loadingOverlay');
    const dataBadge = $('#dataBadge');
    const themeToggle = $('#themeToggle');

    // ---- 行为埋点 ----

    function trackAction(action, detail) {
        try {
            fetch('/api/log/action', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action, detail }),
            });
        } catch (_) { /* 日志上报失败不影响主流程 */ }
    }

    // ---- 工具函数 ----

    function showLoading() { loadingOverlay.classList.add('show'); }
    function hideLoading() { loadingOverlay.classList.remove('show'); }

    async function fetchAPI(url) {
        const res = await fetch(url);
        const json = await res.json();
        if (json.code !== 0) throw new Error(json.error || '请求失败');
        return json.data;
    }

    function formatNum(n, digits = 4) {
        const v = parseFloat(n);
        return isNaN(v) ? '--' : v.toFixed(digits);
    }

    function formatBigNum(n) {
        const v = parseFloat(n);
        if (isNaN(v)) return '--';
        if (v >= 1e8) return (v / 1e8).toFixed(2) + '亿';
        if (v >= 1e4) return (v / 1e4).toFixed(2) + '万';
        return v.toFixed(2);
    }

    function getChartTheme() {
        return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : '';
    }

    function getOrCreateChart(domId) {
        const dom = document.getElementById(domId);
        if (!dom) return null;
        if (charts[domId]) {
            charts[domId].dispose();
        }
        const chart = echarts.init(dom, getChartTheme());
        charts[domId] = chart;
        return chart;
    }

    function daysAgo(n) {
        const d = new Date();
        d.setDate(d.getDate() - n);
        return d.toISOString().split('T')[0];
    }

    function showEmptyChart(domId, msg) {
        const chart = getOrCreateChart(domId);
        if (!chart) return;
        chart.setOption({
            title: {
                text: msg || '暂无数据',
                left: 'center', top: 'center',
                textStyle: { fontSize: 16, color: '#999', fontWeight: 'normal' }
            }
        });
    }

    // ---- 主题切换 ----

    function initTheme() {
        const saved = localStorage.getItem('theme') || 'light';
        document.documentElement.setAttribute('data-theme', saved);
    }

    themeToggle.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme');
        const next = current === 'dark' ? 'light' : 'dark';
        trackAction('toggle_theme', { theme: next });
        document.documentElement.setAttribute('data-theme', next);
        localStorage.setItem('theme', next);
        Object.keys(charts).forEach(id => {
            const dom = document.getElementById(id);
            if (dom && charts[id]) {
                const option = charts[id].getOption();
                charts[id].dispose();
                charts[id] = echarts.init(dom, next === 'dark' ? 'dark' : '');
                charts[id].setOption(option);
            }
        });
    });

    // ---- 搜索 ----

    async function doSearch(keyword) {
        if (!keyword) return;
        trackAction('search', { keyword });
        try {
            const data = await fetchAPI(`/api/fund/search?keyword=${encodeURIComponent(keyword)}`);
            renderSearchResults(data);
        } catch (e) {
            console.error('搜索失败:', e);
            searchResults.innerHTML = '<div class="search-item"><span class="name">搜索失败，请重试</span></div>';
            searchResults.style.display = 'block';
        }
    }

    function renderSearchResults(items) {
        if (!items || items.length === 0) {
            searchResults.innerHTML = '<div class="search-item"><span class="name">未找到匹配基金</span></div>';
            searchResults.style.display = 'block';
            return;
        }
        searchResults.innerHTML = items.map(f => `
            <div class="search-item" data-code="${f.FUND_CODE}" data-name="${f.FUND_SHORT_NAME || f.FUND_NAME || ''}" data-type="${f.FUND_TYPE_PAR || ''}">
                <div>
                    <span class="name">${f.FUND_SHORT_NAME || f.FUND_NAME || '--'}</span>
                    <span class="code">${f.FUND_CODE || '--'}</span>
                </div>
                <span class="type">${f.FUND_TYPE_PAR || ''}</span>
            </div>
        `).join('');
        searchResults.style.display = 'block';

        searchResults.querySelectorAll('.search-item').forEach(el => {
            el.addEventListener('click', () => {
                selectFund({
                    FUND_CODE: el.dataset.code,
                    FUND_SHORT_NAME: el.dataset.name,
                    FUND_TYPE_PAR: el.dataset.type,
                });
                searchResults.style.display = 'none';
            });
        });
    }

    searchBtn.addEventListener('click', () => doSearch(searchInput.value.trim()));
    searchInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') doSearch(searchInput.value.trim());
    });

    document.addEventListener('click', e => {
        if (!e.target.closest('.search-section')) {
            searchResults.style.display = 'none';
        }
    });

    // ---- 选择基金 ----

    async function selectFund(fund) {
        currentFund = fund;
        trackAction('select_fund', { fundCode: fund.FUND_CODE, fundName: fund.FUND_SHORT_NAME });
        searchInput.value = `${fund.FUND_CODE} ${fund.FUND_SHORT_NAME}`;
        emptyState.style.display = 'none';
        fundOverview.style.display = 'block';
        chartSection.style.display = 'block';

        $('#fundName').textContent = fund.FUND_SHORT_NAME || '--';
        $('#fundCodeLabel').textContent = fund.FUND_CODE || '--';
        $('#fundTypeLabel').textContent = fund.FUND_TYPE_PAR || '--';

        showLoading();
        try {
            await loadNavChart();
            await updateOverviewFromNav();
        } catch (e) {
            console.error(e);
        }
        hideLoading();
    }

    function updateOverviewFromNav() {
        // will be called after nav data is loaded
    }

    // ---- 标签页切换 ----

    $$('.tab').forEach(tab => {
        tab.addEventListener('click', async () => {
            $$('.tab').forEach(t => t.classList.remove('active'));
            $$('.tab-panel').forEach(p => p.classList.remove('active'));
            tab.classList.add('active');
            trackAction('switch_tab', { tab: tab.dataset.tab, fundCode: currentFund?.FUND_CODE });
            const panelId = `panel-${tab.dataset.tab}`;
            $(`#${panelId}`).classList.add('active');

            showLoading();
            try {
                switch (tab.dataset.tab) {
                    case 'nav': if (currentFund) await loadNavChart(); break;
                    case 'performance': if (currentFund) await loadPerformanceChart(); break;
                    case 'kline': if (currentFund) await loadKlineChart(); break;
                    case 'index': await loadIndexPanel(); break;
                    case 'asset': if (currentFund) await loadAssetCharts(); break;
                    case 'holding': if (currentFund) await loadHoldingChart(); break;
                }
            } catch (e) {
                console.error('Tab load error:', e);
            }
            hideLoading();
        });
    });

    // ---- 图表 1: 净值走势 ----

    async function loadNavChart(startDate, endDate) {
        if (!currentFund) return;
        const code = currentFund.FUND_CODE;
        let url = `/api/fund/nav?fundCode=${code}`;
        if (startDate) url += `&startDate=${startDate}`;
        if (endDate) url += `&endDate=${endDate}`;

        let data;
        try {
            data = await fetchAPI(url);
        } catch (e) {
            showEmptyChart('chartNav', '净值数据加载失败: ' + e.message);
            return;
        }
        if (!data || data.length === 0) {
            showEmptyChart('chartNav', '暂无净值数据');
            return;
        }

        data.sort((a, b) => (a.END_DATE || '').localeCompare(b.END_DATE || ''));

        const dates = data.map(d => d.END_DATE);
        const unitNav = data.map(d => parseFloat(d.UNIT_NET_VAL) || 0);
        const accumNav = data.map(d => parseFloat(d.ACCUM_NET_VAL) || 0);

        // update overview
        const latest = data[data.length - 1];
        if (latest) {
            const nav = parseFloat(latest.UNIT_NET_VAL);
            const change = parseFloat(latest.UNIT_NV_GR);
            $('#latestNav').textContent = formatNum(nav);
            const changeEl = $('#dailyChange');
            changeEl.textContent = (change >= 0 ? '+' : '') + formatNum(change, 2) + '%';
            changeEl.className = 'stat-value ' + (change >= 0 ? 'up' : 'down');
            $('#accumNav').textContent = formatNum(parseFloat(latest.ACCUM_NET_VAL));
            $('#assetSize').textContent = formatBigNum(latest.ASSET_NET_VAL);
        }

        const chart = getOrCreateChart('chartNav');
        if (!chart) return;

        chart.setOption({
            tooltip: {
                trigger: 'axis',
                formatter: params => {
                    let s = `<strong>${params[0].axisValue}</strong><br/>`;
                    params.forEach(p => {
                        s += `${p.marker} ${p.seriesName}: <strong>${p.value.toFixed(4)}</strong><br/>`;
                    });
                    return s;
                }
            },
            legend: { data: ['单位净值', '累计净值'], top: 5 },
            grid: { left: 60, right: 60, top: 50, bottom: 70 },
            xAxis: { type: 'category', data: dates, boundaryGap: false },
            yAxis: [
                { type: 'value', name: '单位净值', scale: true,
                  axisLabel: { formatter: v => v.toFixed(2) } },
                { type: 'value', name: '累计净值', scale: true,
                  axisLabel: { formatter: v => v.toFixed(2) } },
            ],
            dataZoom: [
                { type: 'inside', start: 0, end: 100 },
                { type: 'slider', start: 0, end: 100, height: 25, bottom: 10 },
            ],
            series: [
                {
                    name: '单位净值', type: 'line', data: unitNav, yAxisIndex: 0,
                    smooth: true, lineStyle: { width: 2 },
                    areaStyle: { opacity: 0.1 },
                    itemStyle: { color: '#4a6cf7' },
                },
                {
                    name: '累计净值', type: 'line', data: accumNav, yAxisIndex: 1,
                    smooth: true, lineStyle: { width: 2, type: 'dashed' },
                    itemStyle: { color: '#a855f7' },
                },
            ],
        });
    }

    // 日期快捷选择 (净值)
    document.querySelectorAll('#panel-nav .range-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#panel-nav .range-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const days = parseInt(btn.dataset.days);
            trackAction('nav_range', { days, fundCode: currentFund?.FUND_CODE });
            const start = daysAgo(days);
            showLoading();
            loadNavChart(start).finally(hideLoading);
        });
    });

    $('#navRefresh').addEventListener('click', () => {
        const start = $('#navStartDate').value;
        const end = $('#navEndDate').value;
        showLoading();
        loadNavChart(start || undefined, end || undefined).finally(hideLoading);
    });

    // ---- 图表 2: 收益对比 ----

    async function loadPerformanceChart() {
        if (!currentFund) return;
        let data;
        try {
            data = await fetchAPI(`/api/fund/performance?fundCode=${currentFund.FUND_CODE}`);
        } catch (e) {
            showEmptyChart('chartPerformance', '收益数据加载失败: ' + e.message);
            return;
        }

        const periods = ['week', 'month', 'qtr', 'year'];
        const labels = ['近1周', '近1月', '近1季', '近1年'];
        const tagMap = { week: '1W', month: '1M', qtr: '1Q', year: '1Y' };

        const nvGrowth = [];
        const yieldRatio = [];

        periods.forEach(p => {
            const items = data[p];
            if (items && items.length > 0) {
                const item = items[0];
                nvGrowth.push(parseFloat(item[`NV_GR_${tagMap[p]}`]) || 0);
                yieldRatio.push(parseFloat(item[`YIELD_RATIO_${tagMap[p]}`]) || 0);
            } else {
                nvGrowth.push(0);
                yieldRatio.push(0);
            }
        });

        const chart = getOrCreateChart('chartPerformance');
        if (!chart) return;

        chart.setOption({
            tooltip: {
                trigger: 'axis',
                formatter: params => {
                    let s = `<strong>${params[0].axisValue}</strong><br/>`;
                    params.forEach(p => {
                        const color = p.value >= 0 ? '#ef4444' : '#22c55e';
                        s += `${p.marker} ${p.seriesName}: <span style="color:${color};font-weight:700">${p.value.toFixed(2)}%</span><br/>`;
                    });
                    return s;
                }
            },
            legend: { data: ['净值增长率', '收益率'], top: 5 },
            grid: { left: 60, right: 40, top: 50, bottom: 40 },
            xAxis: { type: 'category', data: labels },
            yAxis: { type: 'value', name: '%', axisLabel: { formatter: v => v.toFixed(1) + '%' } },
            series: [
                {
                    name: '净值增长率', type: 'bar', data: nvGrowth, barWidth: 30,
                    itemStyle: {
                        color: params => params.value >= 0 ? '#ef4444' : '#22c55e',
                        borderRadius: [4, 4, 0, 0],
                    },
                    label: {
                        show: true, position: 'top',
                        formatter: p => p.value.toFixed(2) + '%',
                        fontSize: 12,
                    }
                },
                {
                    name: '收益率', type: 'bar', data: yieldRatio, barWidth: 30,
                    itemStyle: {
                        color: params => params.value >= 0 ? '#f59e0b' : '#6366f1',
                        borderRadius: [4, 4, 0, 0],
                    },
                    label: {
                        show: true, position: 'top',
                        formatter: p => p.value.toFixed(2) + '%',
                        fontSize: 12,
                    }
                },
            ],
        });
    }

    // ---- 图表 3: K 线 ----

    async function loadKlineChart(startDate, endDate) {
        if (!currentFund) return;
        let url = `/api/fund/kline?fundCode=${currentFund.FUND_CODE}`;
        if (startDate) url += `&startDate=${startDate}`;
        if (endDate) url += `&endDate=${endDate}`;

        let data;
        try {
            data = await fetchAPI(url);
        } catch (e) {
            showEmptyChart('chartKline', '数据加载失败: ' + e.message);
            return;
        }
        if (!data || data.length === 0) {
            showEmptyChart('chartKline', '暂无K线数据（仅上市基金支持）');
            return;
        }

        data.sort((a, b) => (a.TRADE_DATE || '').localeCompare(b.TRADE_DATE || ''));

        const dates = data.map(d => d.TRADE_DATE);
        const ohlc = data.map(d => [
            parseFloat(d.OPEN_PRICE) || 0,
            parseFloat(d.CLOSE_PRICE) || 0,
            parseFloat(d.LOW_PRICE) || 0,
            parseFloat(d.HIGH_PRICE) || 0,
        ]);
        const volumes = data.map(d => {
            const o = parseFloat(d.OPEN_PRICE) || 0;
            const c = parseFloat(d.CLOSE_PRICE) || 0;
            return {
                value: parseInt(d.TRADE_VOL) || 0,
                itemStyle: { color: c >= o ? '#ef4444' : '#22c55e' }
            };
        });

        const chart = getOrCreateChart('chartKline');
        if (!chart) return;

        chart.setOption({
            tooltip: {
                trigger: 'axis',
                axisPointer: { type: 'cross' },
                formatter: params => {
                    if (!params || params.length === 0) return '';
                    const date = params[0].axisValue;
                    let s = `<strong>${date}</strong><br/>`;
                    params.forEach(p => {
                        if (p.seriesName === 'K线' && p.data) {
                            s += `开: ${p.data[1]?.toFixed(4) ?? '--'}<br/>`;
                            s += `收: ${p.data[2]?.toFixed(4) ?? '--'}<br/>`;
                            s += `低: ${p.data[3]?.toFixed(4) ?? '--'}<br/>`;
                            s += `高: ${p.data[4]?.toFixed(4) ?? '--'}<br/>`;
                        }
                        if (p.seriesName === '成交量') {
                            s += `量: ${(p.data?.value ?? p.data ?? 0).toLocaleString()}<br/>`;
                        }
                    });
                    return s;
                }
            },
            grid: [
                { left: 60, right: 40, top: 30, height: '55%' },
                { left: 60, right: 40, top: '72%', height: '18%' },
            ],
            xAxis: [
                { type: 'category', data: dates, gridIndex: 0, boundaryGap: true,
                  axisLine: { lineStyle: { color: '#999' } } },
                { type: 'category', data: dates, gridIndex: 1, boundaryGap: true,
                  axisLabel: { show: false } },
            ],
            yAxis: [
                { type: 'value', scale: true, gridIndex: 0,
                  axisLabel: { formatter: v => v.toFixed(2) },
                  splitLine: { lineStyle: { opacity: 0.3 } } },
                { type: 'value', scale: true, gridIndex: 1,
                  axisLabel: { formatter: v => v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(0) + 'K' : v },
                  splitLine: { show: false } },
            ],
            dataZoom: [
                { type: 'inside', xAxisIndex: [0, 1], start: 50, end: 100 },
                { type: 'slider', xAxisIndex: [0, 1], start: 50, end: 100, height: 20, bottom: 5 },
            ],
            series: [
                {
                    name: 'K线', type: 'candlestick', data: ohlc, xAxisIndex: 0, yAxisIndex: 0,
                    itemStyle: {
                        color: '#ef4444', color0: '#22c55e',
                        borderColor: '#ef4444', borderColor0: '#22c55e',
                    },
                },
                {
                    name: '成交量', type: 'bar', data: volumes, xAxisIndex: 1, yAxisIndex: 1,
                },
            ],
        });
    }

    document.querySelectorAll('#panel-kline .range-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#panel-kline .range-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            trackAction('kline_range', { days: btn.dataset.days, fundCode: currentFund?.FUND_CODE });
            showLoading();
            loadKlineChart(daysAgo(parseInt(btn.dataset.days))).finally(hideLoading);
        });
    });

    // ---- 图表 4: 基金指数 ----

    async function loadIndexPanel() {
        if (currentIndex) {
            await loadIndexTrend(currentIndex.IND_CODE);
        }
    }

    async function searchIndex(keyword) {
        const data = await fetchAPI(`/api/index/search?keyword=${encodeURIComponent(keyword)}`);
        const list = $('#indexList');
        list.innerHTML = data.map(idx =>
            `<span class="index-chip" data-code="${idx.IND_CODE}" data-name="${idx.IND_SHORT_NAME}">${idx.IND_CODE} ${idx.IND_SHORT_NAME}</span>`
        ).join('');

        list.querySelectorAll('.index-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                list.querySelectorAll('.index-chip').forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                currentIndex = { IND_CODE: chip.dataset.code, IND_SHORT_NAME: chip.dataset.name };
                showLoading();
                loadIndexTrend(chip.dataset.code).finally(hideLoading);
            });
        });

        if (data.length > 0) {
            currentIndex = data[0];
            list.querySelector('.index-chip').classList.add('active');
            await loadIndexTrend(data[0].IND_CODE);
        }
    }

    async function loadIndexTrend(indCode) {
        const period = $('#indexPeriod').value;
        const data = await fetchAPI(`/api/index/trend?indCode=${indCode}&period=${period}`);
        if (!data || data.length === 0) return;

        data.sort((a, b) => (a.END_DATE || '').localeCompare(b.END_DATE || ''));

        const dates = data.map(d => d.END_DATE);
        const closes = data.map(d => parseFloat(d.CLOSE_PRICE) || 0);
        const highs = data.map(d => parseFloat(d.HIGH_PRICE) || 0);
        const lows = data.map(d => parseFloat(d.LOW_PRICE) || 0);

        const chart = getOrCreateChart('chartIndex');
        if (!chart) return;

        const name = currentIndex ? currentIndex.IND_SHORT_NAME : indCode;

        chart.setOption({
            tooltip: {
                trigger: 'axis',
                formatter: params => {
                    const p = params[0];
                    const idx = p.dataIndex;
                    return `<strong>${p.axisValue}</strong><br/>
                        收盘: ${closes[idx].toFixed(2)}<br/>
                        最高: ${highs[idx].toFixed(2)}<br/>
                        最低: ${lows[idx].toFixed(2)}`;
                }
            },
            legend: { data: [name + ' 收盘价'], top: 5 },
            grid: { left: 70, right: 40, top: 50, bottom: 70 },
            xAxis: { type: 'category', data: dates, boundaryGap: false },
            yAxis: {
                type: 'value', scale: true, name: '点位',
                axisLabel: { formatter: v => v.toFixed(0) },
            },
            dataZoom: [
                { type: 'inside', start: 0, end: 100 },
                { type: 'slider', start: 0, end: 100, height: 25, bottom: 10 },
            ],
            series: [{
                name: name + ' 收盘价', type: 'line', data: closes,
                smooth: true, lineStyle: { width: 2 },
                areaStyle: {
                    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                        { offset: 0, color: 'rgba(74, 108, 247, 0.3)' },
                        { offset: 1, color: 'rgba(74, 108, 247, 0.02)' },
                    ])
                },
                itemStyle: { color: '#4a6cf7' },
            }],
        });
    }

    $('#indexSearchBtn').addEventListener('click', () => {
        const kw = $('#indexSearchInput').value.trim();
        if (kw) {
            trackAction('index_search', { keyword: kw });
            showLoading();
            searchIndex(kw).finally(hideLoading);
        }
    });

    $('#indexSearchInput').addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            const kw = e.target.value.trim();
            if (kw) { showLoading(); searchIndex(kw).finally(hideLoading); }
        }
    });

    $('#indexPeriod').addEventListener('change', () => {
        if (currentIndex) {
            showLoading();
            loadIndexTrend(currentIndex.IND_CODE).finally(hideLoading);
        }
    });

    // ---- 图表 5: 资产配置 ----

    async function loadAssetCharts() {
        if (!currentFund) return;
        const data = await fetchAPI(`/api/fund/asset-alloc?fundCode=${currentFund.FUND_CODE}`);
        if (!data || data.length === 0) {
            showEmptyChart('chartAssetPie', '暂无资产配置数据');
            showEmptyChart('chartAssetBar', '暂无资产配置数据');
            return;
        }

        const filtered = data.filter(d => parseFloat(d.RATIO_IN_NV) > 0.01);
        const displayData = filtered.length > 0 ? filtered : data;

        const pieData = displayData.map(d => ({
            name: d.ASSET_TYPE_PAR || '其他',
            value: parseFloat(d.RATIO_IN_NV) || 0,
        }));

        const pieChart = getOrCreateChart('chartAssetPie');
        if (pieChart) {
            pieChart.setOption({
                title: { text: '资产配置占比', left: 'center', top: 10, textStyle: { fontSize: 15 } },
                tooltip: { trigger: 'item', formatter: '{b}: {d}%' },
                legend: { orient: 'vertical', left: 10, top: 'center' },
                color: ['#4a6cf7', '#a855f7', '#f59e0b', '#22c55e', '#ef4444', '#6366f1'],
                series: [{
                    type: 'pie', radius: ['40%', '70%'], center: ['55%', '55%'],
                    data: pieData,
                    label: { formatter: '{b}\n{d}%', fontSize: 12 },
                    emphasis: {
                        itemStyle: { shadowBlur: 10, shadowOffsetX: 0, shadowColor: 'rgba(0,0,0,0.3)' }
                    },
                    itemStyle: { borderRadius: 6, borderColor: 'transparent', borderWidth: 2 },
                }],
            });
        }

        // 柱状图 (市值)
        const barChart = getOrCreateChart('chartAssetBar');
        if (barChart) {
            barChart.setOption({
                title: { text: '资产市值分布', left: 'center', top: 10, textStyle: { fontSize: 15 } },
                tooltip: {
                    trigger: 'axis',
                    formatter: params => {
                        const p = params[0];
                        return `${p.name}<br/>市值: ${formatBigNum(p.value * 1e4)}`;
                    }
                },
                grid: { left: 80, right: 30, top: 50, bottom: 60 },
                xAxis: { type: 'category', data: displayData.map(d => d.ASSET_TYPE_PAR || '其他'),
                    axisLabel: { rotate: 30, fontSize: 11 } },
                yAxis: { type: 'value', name: '万元',
                    axisLabel: { formatter: v => formatBigNum(v * 1e4) } },
                series: [{
                    type: 'bar', barWidth: 40,
                    data: displayData.map(d => ({
                        value: parseFloat(d.ASSET_MARKET_VALUE) / 1e4 || 0,
                        itemStyle: { borderRadius: [6, 6, 0, 0] },
                    })),
                    itemStyle: {
                        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                            { offset: 0, color: '#6b8cff' },
                            { offset: 1, color: '#4a6cf7' },
                        ])
                    },
                }],
            });
        }
    }

    // ---- 图表 6: 重仓股票 ----

    async function loadHoldingChart() {
        if (!currentFund) return;
        let data;
        try {
            data = await fetchAPI(`/api/fund/stock-holding?fundCode=${currentFund.FUND_CODE}`);
        } catch (e) {
            showEmptyChart('chartHolding', '数据加载失败: ' + e.message);
            return;
        }
        if (!data || data.length === 0) {
            showEmptyChart('chartHolding', '暂无重仓股票数据');
            return;
        }

        data.sort((a, b) => parseFloat(b.RATIO_IN_NV) - parseFloat(a.RATIO_IN_NV));
        const top = data.slice(0, 10).reverse();

        const chart = getOrCreateChart('chartHolding');
        if (!chart) return;

        chart.setOption({
            tooltip: {
                trigger: 'axis',
                formatter: params => {
                    const p = params[0];
                    const idx = top.length - 1 - p.dataIndex;
                    const item = top[p.dataIndex];
                    return `<strong>${item?.STK_SHORT_NAME || ''}</strong> (${item?.STK_CODE || ''})<br/>
                        占净值比: ${p.value}%<br/>
                        市值: ${formatBigNum(item?.FAIR_VALUE)}`;
                }
            },
            grid: { left: 110, right: 60, top: 20, bottom: 30 },
            xAxis: {
                type: 'value', name: '占净值比(%)',
                axisLabel: { formatter: v => v + '%' },
            },
            yAxis: {
                type: 'category',
                data: top.map(d => `${d.STK_SHORT_NAME}\n${d.STK_CODE}`),
                axisLabel: { fontSize: 12 },
            },
            series: [{
                type: 'bar', barWidth: 20,
                data: top.map((d, i) => ({
                    value: parseFloat(d.RATIO_IN_NV) || 0,
                    itemStyle: {
                        borderRadius: [0, 4, 4, 0],
                        color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [
                            { offset: 0, color: '#4a6cf7' },
                            { offset: 1, color: '#a855f7' },
                        ])
                    },
                })),
                label: {
                    show: true, position: 'right',
                    formatter: p => p.value.toFixed(2) + '%',
                    fontSize: 12,
                },
            }],
        });
    }

    // ---- 热门基金快捷入口 ----

    $$('.chip[data-code]').forEach(chip => {
        chip.addEventListener('click', () => {
            const code = chip.dataset.code;
            trackAction('quick_select', { fundCode: code });
            searchInput.value = code;
            doSearch(code);
        });
    });

    // ---- 窗口缩放自适应 ----

    window.addEventListener('resize', () => {
        Object.values(charts).forEach(c => c && c.resize());
    });

    // ---- 初始化 ----

    initTheme();
    dataBadge.textContent = document.title.includes('mock') ? '模拟数据' : '财新数据';

})();
