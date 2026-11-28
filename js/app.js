/* ==========================================================================
   Bangladesh Army Mass Graveyards — WebGIS Portal
   Application logic: data loading, map layers, filtering, chart, stats, CSV
   ========================================================================== */

(() => {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* CONFIG                                                              */
  /* ------------------------------------------------------------------ */
  const CONFIG = {
    graveyardsUrl: 'data/graveyards.geojson',
    districtsUrl:  'data/districts.geojson',
    // property names — adjust here if your GeoJSON attribute names differ
    fields: {
      district:  'District',      // graveyard point property
      thana:     'Thana_Upaz',
      union:     'Union_Pour',
      village:   'Village_Pa',
      mapSheet:  'Map_Sheet',
      distName:  'adm2_name',     // district polygon property
      divName:   'adm1_name',
      distPcode: 'adm2_pcode',
      distArea:  'area_sqkm'
    },
    initialCenter: [90.3563, 23.685],
    initialZoom: 6.4
  };

  const GLYPHS = 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf';

  const BASEMAPS = {
    light: {
      name: 'Light',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
      attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, FAO, NOAA, USGS'
    },
    dark: {
      name: 'Dark',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
      attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, FAO, NOAA, USGS'
    },
    osm: {
      name: 'OSM',
      tiles: ['https://a.tile.openstreetmap.org/{z}/{x}/{y}.png',
              'https://b.tile.openstreetmap.org/{z}/{x}/{y}.png',
              'https://c.tile.openstreetmap.org/{z}/{x}/{y}.png'],
      attribution: '&copy; OpenStreetMap contributors'
    },
    satellite: {
      name: 'Satellite',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      attribution: 'Tiles &copy; Esri &mdash; Esri, Maxar, Earthstar Geographics'
    }
  };

  function buildStyle(key) {
    const bm = BASEMAPS[key];
    return {
      version: 8,
      glyphs: GLYPHS,
      sources: {
        basemap: { type: 'raster', tiles: bm.tiles, tileSize: 256, attribution: bm.attribution }
      },
      layers: [{ id: 'basemap', type: 'raster', source: 'basemap' }]
    };
  }

  /* ------------------------------------------------------------------ */
  /* STATE                                                               */
  /* ------------------------------------------------------------------ */
  const state = {
    map: null,
    districtsData: null,
    graveyardsData: null,
    countsByDistrict: new Map(), // districtName -> count
    activeDistrict: null,        // adm2_name string or null
    currentBasemap: 'light',
    chart: null
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  /* ------------------------------------------------------------------ */
  /* BOOTSTRAP                                                           */
  /* ------------------------------------------------------------------ */
  document.addEventListener('DOMContentLoaded', init);

  async function init() {
    $('#footerYear').textContent = new Date().getFullYear();
    wireStaticUI();

    state.map = new maplibregl.Map({
      container: 'map',
      style: buildStyle('light'),
      center: CONFIG.initialCenter,
      zoom: CONFIG.initialZoom,
      attributionControl: true,
      // keep the WebGL buffer so "Export Map" (window.print) doesn't print a blank map
      canvasContextAttributes: { preserveDrawingBuffer: true }
    });
    state.map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
    state.map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

    // Register the 'load' listener immediately; if it were attached after the
    // data fetch, a map that finished loading first would leave the spinner forever.
    const mapReady = new Promise(resolve => {
      if (state.map.loaded()) resolve(); else state.map.once('load', resolve);
    });

    try {
      const [districts, graveyards] = await Promise.all([
        fetchJSON(CONFIG.districtsUrl),
        fetchJSON(CONFIG.graveyardsUrl),
        mapReady
      ]);
      state.districtsData = districts;
      state.graveyardsData = graveyards;
      computeCounts();

      wireMapEvents();
      addLayers();
      buildDistrictList();
      buildChart();
      updateStats();
      hideLoading();
    } catch (err) {
      console.error(err);
      $('.loading-text').textContent =
        'Could not load data/graveyards.geojson or data/districts.geojson. ' +
        'See README.md for conversion instructions, then place both files in the /data folder.';
      $('.loading-spinner').style.display = 'none';
    }
  }

  async function fetchJSON(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
    return res.json();
  }

  function hideLoading() {
    setTimeout(() => $('#loadingOverlay').classList.add('hidden'), 300);
  }

  /* ------------------------------------------------------------------ */
  /* DATA PREP                                                           */
  /* ------------------------------------------------------------------ */
  function computeCounts() {
    const f = CONFIG.fields;
    state.countsByDistrict.clear();
    for (const feat of state.graveyardsData.features) {
      const name = (feat.properties[f.district] || 'Unknown').trim();
      state.countsByDistrict.set(name, (state.countsByDistrict.get(name) || 0) + 1);
    }
  }

  function districtNameList() {
    const f = CONFIG.fields;
    return state.districtsData.features
      .map(ft => ft.properties[f.distName])
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
  }

  function filteredGraveyardCollection(districtName) {
    if (!districtName) return state.graveyardsData;
    const f = CONFIG.fields;
    return {
      type: 'FeatureCollection',
      features: state.graveyardsData.features.filter(
        ft => (ft.properties[f.district] || '').trim() === districtName
      )
    };
  }

  /* ------------------------------------------------------------------ */
  /* MAP LAYERS                                                          */
  /* ------------------------------------------------------------------ */
  // Sources + layers. Called on first load and again after every basemap swap
  // (setStyle wipes custom layers). Event handlers live in wireMapEvents(), which
  // runs once — layer-bound handlers keep working when a layer with the same id is re-added.
  function addLayers() {
    const map = state.map;
    const f = CONFIG.fields;
    const isDark = state.currentBasemap === 'dark' || state.currentBasemap === 'satellite';

    // ---- District polygons ----
    if (!map.getSource('districts')) {
      map.addSource('districts', { type: 'geojson', data: state.districtsData });
      map.addLayer({
        id: 'districts-fill', type: 'fill', source: 'districts',
        paint: { 'fill-color': '#1A3A66', 'fill-opacity': 0.04 }
      });
      map.addLayer({
        id: 'districts-outline', type: 'line', source: 'districts',
        paint: { 'line-color': isDark ? '#C7D0DE' : '#5B6678', 'line-width': 0.8, 'line-opacity': isDark ? 0.55 : 0.6 }
      });
      map.addLayer({
        id: 'districts-selected-outline', type: 'line', source: 'districts',
        paint: { 'line-color': '#C9932E', 'line-width': 3 },
        filter: ['==', ['get', f.distName], state.activeDistrict || '__none__']
      });
    }

    // ---- Graveyard points (individual markers, no clustering) ----
    if (!map.getSource('graveyards')) {
      map.addSource('graveyards', {
        type: 'geojson',
        data: filteredGraveyardCollection(state.activeDistrict),
        generateId: true
      });

      map.addLayer({
        id: 'graveyard-points', type: 'circle', source: 'graveyards',
        paint: {
          'circle-color': '#C9932E',
          'circle-radius': ['case', ['boolean', ['feature-state', 'hover'], false], 9, 6.5],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff'
        }
      });
    }
  }

  function wireMapEvents() {
    const map = state.map;
    const f = CONFIG.fields;
    let hoveredId = null;

    const pointsAt = (pt) => map.getLayer('graveyard-points')
      ? map.queryRenderedFeatures(pt, { layers: ['graveyard-points'] }) : [];

    map.on('mousemove', 'districts-fill', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'districts-fill', () => { map.getCanvas().style.cursor = ''; });
    map.on('click', 'districts-fill', (e) => {
      if (pointsAt(e.point).length) return; // a point click opens its popup instead
      setDistrictFilter(e.features[0].properties[f.distName]);
    });

    map.on('mousemove', 'graveyard-points', (e) => {
      map.getCanvas().style.cursor = 'pointer';
      if (e.features.length === 0) return;
      if (hoveredId !== null) map.setFeatureState({ source: 'graveyards', id: hoveredId }, { hover: false });
      hoveredId = e.features[0].id;
      map.setFeatureState({ source: 'graveyards', id: hoveredId }, { hover: true });
    });
    map.on('mouseleave', 'graveyard-points', () => {
      map.getCanvas().style.cursor = '';
      if (hoveredId !== null && map.getSource('graveyards')) {
        map.setFeatureState({ source: 'graveyards', id: hoveredId }, { hover: false });
      }
      hoveredId = null;
    });

    map.on('click', 'graveyard-points', (e) => {
      const p = e.features[0].properties;
      const html = `
        <div class="gp-popup-head">${escapeHtml(p[f.district] || 'Graveyard site')}</div>
        <div class="gp-popup-body">
          <div class="gp-popup-row"><span class="k">Thana / Upazila</span><span class="v">${escapeHtml(p[f.thana] || '—')}</span></div>
          <div class="gp-popup-row"><span class="k">Union / Pourashava</span><span class="v">${escapeHtml(p[f.union] || '—')}</span></div>
          <div class="gp-popup-row"><span class="k">Village / Para</span><span class="v">${escapeHtml(p[f.village] || '—')}</span></div>
          <div class="gp-popup-row"><span class="k">Map Sheet</span><span class="v">${escapeHtml(p[f.mapSheet] || '—')}</span></div>
        </div>`;
      new maplibregl.Popup({ closeButton: true, maxWidth: '260px' })
        .setLngLat(e.features[0].geometry.coordinates)
        .setHTML(html)
        .addTo(map);
    });
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  }

  /* ------------------------------------------------------------------ */
  /* FILTERING                                                           */
  /* ------------------------------------------------------------------ */
  function setDistrictFilter(name) {
    const f = CONFIG.fields;
    state.activeDistrict = (state.activeDistrict === name) ? null : name;

    const src = state.map.getSource('graveyards');
    if (src) src.setData(filteredGraveyardCollection(state.activeDistrict));

    state.map.setFilter('districts-selected-outline',
      ['==', ['get', f.distName], state.activeDistrict || '__none__']);

    // fly to
    if (state.activeDistrict) {
      const feat = state.districtsData.features.find(ft => ft.properties[f.distName] === state.activeDistrict);
      if (feat) {
        const bbox = turf.bbox(feat);
        state.map.fitBounds(bbox, { padding: 60, duration: 900, maxZoom: 11 });
      }
    } else {
      state.map.flyTo({ center: CONFIG.initialCenter, zoom: CONFIG.initialZoom, duration: 900 });
    }

    updateStats();
    updateChartHighlight();
    updateDistrictListActive();
    updateFilterChip();
  }

  function updateFilterChip() {
    const chip = $('#filterChip');
    if (state.activeDistrict) {
      $('#filterChipText').textContent = state.activeDistrict;
      chip.classList.remove('hidden');
    } else {
      chip.classList.add('hidden');
    }
  }

  /* ------------------------------------------------------------------ */
  /* SIDEBAR: STATS                                                      */
  /* ------------------------------------------------------------------ */
  function updateStats() {
    const total = state.graveyardsData.features.length;
    const districtsWithData = state.countsByDistrict.size;
    const shown = filteredGraveyardCollection(state.activeDistrict).features.length;
    const avg = districtsWithData ? Math.round(total / districtsWithData) : 0;

    animateNumber('#statTotal', total);
    animateNumber('#statDistricts', districtsWithData);
    animateNumber('#statShown', shown);
    animateNumber('#statAvg', avg);
  }

  function animateNumber(sel, target) {
    const el = $(sel);
    const start = parseInt(el.textContent.replace(/,/g,''), 10) || 0;
    const duration = 500;
    const t0 = performance.now();
    function tick(now) {
      const p = Math.min(1, (now - t0) / duration);
      const val = Math.round(start + (target - start) * (1 - Math.pow(1 - p, 3)));
      el.textContent = val.toLocaleString();
      if (p < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  /* ------------------------------------------------------------------ */
  /* SIDEBAR: DISTRICT LIST                                              */
  /* ------------------------------------------------------------------ */
  function buildDistrictList() {
    const ul = $('#districtList');
    ul.innerHTML = '';
    const names = districtNameList();
    names.forEach(name => {
      const li = document.createElement('li');
      li.className = 'district-item';
      li.setAttribute('role', 'option');
      li.dataset.name = name;
      const count = state.countsByDistrict.get(name) || 0;
      li.innerHTML = `<span class="d-name">${escapeHtml(name)}</span><span class="d-count">${count}</span>`;
      li.addEventListener('click', () => setDistrictFilter(name));
      ul.appendChild(li);
    });
  }

  function updateDistrictListActive() {
    $$('.district-item').forEach(li => {
      li.classList.toggle('active', li.dataset.name === state.activeDistrict);
    });
  }

  function wireDistrictSearch() {
    $('#districtSearch').addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      $$('.district-item').forEach(li => {
        const match = li.dataset.name.toLowerCase().includes(q);
        li.classList.toggle('no-match', !match);
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /* CHART                                                               */
  /* ------------------------------------------------------------------ */
  function buildChart() {
    const sorted = Array.from(state.countsByDistrict.entries()).sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, 12);
    $('#chartSub').textContent = `Top ${top.length} of ${sorted.length} districts`;

    const ctx = $('#districtChart').getContext('2d');
    const isDark = document.documentElement.dataset.theme === 'dark';

    state.chart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: top.map(d => d[0]),
        datasets: [{
          label: 'Graveyards',
          data: top.map(d => d[1]),
          backgroundColor: top.map(d => d[0] === state.activeDistrict ? '#C9932E' : (isDark ? '#254A80' : '#1A3A66')),
          borderRadius: 5,
          maxBarThickness: 16
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 500, easing: 'easeOutCubic' },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: { label: (c) => ` ${c.parsed.x} graveyards` }
          }
        },
        onClick: (evt, els) => {
          if (!els.length) return;
          const label = state.chart.data.labels[els[0].index];
          setDistrictFilter(label);
        },
        scales: {
          x: { beginAtZero: true, grid: { color: isDark ? '#243350' : '#E4E8EE' }, ticks: { precision: 0 } },
          y: { grid: { display: false }, ticks: { autoSkip: false, font: { size: 11 } } }
        }
      }
    });
  }

  function updateChartHighlight() {
    if (!state.chart) return;
    state.chart.data.datasets[0].backgroundColor = state.chart.data.labels.map(
      l => l === state.activeDistrict ? '#C9932E' : (document.documentElement.dataset.theme === 'dark' ? '#254A80' : '#1A3A66')
    );
    state.chart.update();
  }

  /* ------------------------------------------------------------------ */
  /* CSV EXPORT                                                          */
  /* ------------------------------------------------------------------ */
  function downloadCsv() {
    const f = CONFIG.fields;
    const cols = [f.district, f.thana, f.union, f.village, f.mapSheet];
    const rows = filteredGraveyardCollection(state.activeDistrict).features.map(ft => {
      const [lng, lat] = ft.geometry.coordinates;
      return [...cols.map(c => ft.properties[c] ?? ''), lat, lng];
    });
    const header = [...cols, 'Latitude', 'Longitude'];
    const csv = [header, ...rows]
      .map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `graveyards_${state.activeDistrict ? state.activeDistrict.replace(/\s+/g, '_') : 'all'}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  /* ------------------------------------------------------------------ */
  /* STATIC UI WIRING                                                    */
  /* ------------------------------------------------------------------ */
  function wireStaticUI() {
    wireDistrictSearch();

    // Basemap switcher
    $$('.basemap-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.style;
        if (key === state.currentBasemap) return;
        $$('.basemap-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.currentBasemap = key;
        // 'style.load' fires once the new style is fully parsed; 'styledata' can fire
        // earlier, when adding sources still throws "Style is not done loading".
        state.map.once('style.load', () => {
          if (state.graveyardsData) addLayers(); // re-add data layers (new style clears them)
        });
        state.map.setStyle(buildStyle(key), { diff: false });
      });
    });

    // Reset / clear filter
    $('#clearFilterBtn').addEventListener('click', () => { if (state.activeDistrict) setDistrictFilter(state.activeDistrict); });
    $('#filterChipClear').addEventListener('click', () => { if (state.activeDistrict) setDistrictFilter(state.activeDistrict); });

    // CSV
    $('#downloadCsvBtn').addEventListener('click', downloadCsv);

    // About modal
    $('#aboutBtn').addEventListener('click', () => $('#aboutModal').classList.remove('hidden'));
    $('#aboutClose').addEventListener('click', () => $('#aboutModal').classList.add('hidden'));
    $('#aboutModal').addEventListener('click', (e) => { if (e.target.id === 'aboutModal') $('#aboutModal').classList.add('hidden'); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#aboutModal').classList.add('hidden'); });

    // Print / export
    $('#printBtn').addEventListener('click', () => window.print());

    // Legend collapse
    $('#legendToggle').addEventListener('click', () => {
      const body = $('#legendBody');
      body.classList.toggle('collapsed');
      $('#legendToggle').textContent = body.classList.contains('collapsed') ? '+' : '\u2212';
    });

    // Theme toggle
    $('#themeToggle').addEventListener('click', toggleTheme);
  }

  function toggleTheme() {
    const html = document.documentElement;
    const goingDark = html.dataset.theme !== 'dark';
    html.dataset.theme = goingDark ? 'dark' : 'light';

    // auto-swap basemap to match, if user hasn't manually chosen otherwise
    const desired = goingDark ? 'dark' : 'light';
    if ((goingDark && state.currentBasemap === 'light') || (!goingDark && state.currentBasemap === 'dark')) {
      const btn = document.querySelector(`.basemap-btn[data-style="${desired}"]`);
      if (btn) btn.click();
    }
    if (state.chart) {
      state.chart.options.scales.x.grid.color = goingDark ? '#243350' : '#E4E8EE';
      updateChartHighlight();
    }
  }

})();
