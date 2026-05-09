// ====================================================================================
// !!! KONFIGURASI HIVEMQ CLOUD & LOCAL STORAGE !!!
// ====================================================================================
const broker = {
    host: '52b2f3195b8c46cc8cc6946d9592bca7.s1.eu.hivemq.cloud', // GANTI: Cluster URL HiveMQ Anda
    port: 8884, // Port WebSocket TLS
    protocol: 'wss',
    username: 'kbthebat', // GANTI: MQTT Username
    password: 'Kbt_hebat1', // GANTI: MQTT Password
    path: '/mqtt'
};
const MQTT_TOPIC = "vts/data/esp32";

// Memuat riwayat dari localStorage
let shockHistory = JSON.parse(localStorage.getItem('shock_history')) || [];
let doorHistory = JSON.parse(localStorage.getItem('door_history')) || [];
// ====================================================================================

const ACCENT_COLOR = '#79becb';
const historyLimit = 12;
const RED_COLOR = '#cc4f4f';

let isInitialLoad = true;

// --- PETA LEAFLET INSIALISASI ---
const DEFAULT_LAT = -6.200000;
const DEFAULT_LON = 106.816666;

// PENTING: Map harus didefinisikan sebagai variabel global agar bisa diakses
// oleh fungsi checkMapVisibility dan toggle map listener.
const map = L.map('mapid', { zoomControl: false }).setView([DEFAULT_LAT, DEFAULT_LON], 13);
window.map = map;

L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {

    attribution: '&copy; <a href="http://osm.org/copyright">OpenStreetMap</a> contributors'
}).addTo(map);

let deviceMarker = L.marker([DEFAULT_LAT, DEFAULT_LON], {
    icon: L.divIcon({
        className: 'custom-div-icon',
        html: `<div style="background-color: ${ACCENT_COLOR}; width: 15px; height: 15px; border-radius: 50%; border: 3px solid #1e1e1e; box-shadow: 0 0 5px ${ACCENT_COLOR};"></div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10]
    })
}).addTo(map);

// --- CHART.JS INSIALISASI ---
const ctx = document.getElementById('shockHistoryChart').getContext('2d');
const shockChart = new Chart(ctx, {
    type: 'line',
    data: {
        labels: Array(historyLimit).fill(''),
        datasets: [{
            label: 'Max Shock Intensity (Raw)',
            data: Array(historyLimit).fill(0),
            borderColor: RED_COLOR,
            backgroundColor: 'rgba(204, 79, 79, 0.15)',
            tension: 0.4,
            fill: true,
            pointRadius: 4,
            pointHoverRadius: 6,
        }]
    },
    options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
            y: {
                beginAtZero: true,
                suggestedMax: 1000,
                grid: { color: 'rgba(255, 255, 255, 0.1)' },
                ticks: { color: '#f0f0f0' }
            },
            x: {
                grid: { color: 'rgba(255, 255, 255, 0.1)' },
                ticks: { color: '#f0f0f0' }
            }
        },
        plugins: {
            legend: { display: false }
        }
    }
});

// ========================================================================
// --- FUNGSI DISPLAY DATA (Latest) ---
// ========================================================================
// [Semua fungsi displayPeriodicData, displayDoorCountDetail, displayShockEvent tetap sama]
/** Memperbarui data MPU, GPS, dan Timestamp Periodic */
function displayPeriodicData(data) {
    if (!data) return;

    // --- 1. Map & GPS ---
    const latVal = parseFloat(data.latitude);
    const lonVal = parseFloat(data.longitude);

    if (!isNaN(latVal) && !isNaN(lonVal) && latVal !== 0 && lonVal !== 0) {
        document.getElementById('latitude-value').textContent = latVal.toFixed(6);
        document.getElementById('longitude-value').textContent = lonVal.toFixed(6);

        deviceMarker.setLatLng([latVal, lonVal]);

        // Selalu pusatkan peta ke titik koordinat terbaru
        map.setView([latVal, lonVal], map.getZoom(), { animate: true, duration: 0.5 });
    } else {
        document.getElementById('latitude-value').textContent = '--';
        document.getElementById('longitude-value').textContent = '--';
    }

    // --- 2. MPU & Velocity ---
    document.getElementById('accelX-value').textContent = data.accelx || '--';
    document.getElementById('accelY-value').textContent = data.accely || '--';
    document.getElementById('accelZ-value').textContent = data.accelz || '--';
    document.getElementById('gyroX-value').textContent = data.gyrox || '--';
    document.getElementById('gyroY-value').textContent = data.gyroy || '--';
    document.getElementById('gyroZ-value').textContent = data.gyroz || '--';

    const velocity = parseFloat(data.velocity);
    document.getElementById('speed-value').innerHTML = !isNaN(velocity) ? `${velocity.toFixed(1)} <small class="text-muted fs-6">km/h</small>` : '-- <small class="text-muted fs-6">km/h</small>';


    // --- 3. Timestamp (Last Periodic Data Stamp) ---
    // Gunakan waktu event atau waktu saat ini jika tidak ada
    let timestamp = data.event_time ? new Date(data.event_time) : new Date();

    if (!isNaN(timestamp.getTime())) {
        document.getElementById('date-value').textContent = timestamp.toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' });
        document.getElementById('time-value').textContent = timestamp.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } else {
        document.getElementById('date-value').textContent = 'N/A';
        document.getElementById('time-value').textContent = 'N/A';
    }
}

/** Memperbarui data Cycle Count dan Status Pintu */
function displayDoorCountDetail(data) {
    // Asumsi data adalah objek tunggal dari array [0]
    if (!data || data.open_count === undefined) {
        // Jika data kosong, tampilkan status error atau offline (opsional)
        document.getElementById('door_status-value').textContent = 'OFFLINE';
        document.getElementById('door_status-value').classList.remove('status-open');
        document.getElementById('door_status-value').classList.add('status-closed');
        document.getElementById('open_count-value').textContent = '--';
        return;
    }

    const openCount = parseInt(data.open_count);
    const doorStatusElement = document.getElementById('door_status-value');

    // Logic Status ONLINE/OFFLINE
    doorStatusElement.textContent = 'ONLINE';
    doorStatusElement.classList.add('status-open');
    doorStatusElement.classList.remove('status-closed'); // Asumsi ONLINE adalah status OK

    document.getElementById('open_count-value').textContent = openCount.toLocaleString();

    // Last Access Point Detail
    const doorLat = parseFloat(data.latitude);
    const doorLon = parseFloat(data.longitude);
    const doorTimestamp = data.event_time ? new Date(data.event_time) : null;

    if (!isNaN(doorLat) && !isNaN(doorLon) && (doorLat !== 0 || doorLon !== 0)) {
        document.getElementById('door-location-value').textContent = `${doorLon.toFixed(4)}, ${doorLat.toFixed(4)}`;
    } else {
        document.getElementById('door-location-value').textContent = 'Location N/A';
    }

    if (doorTimestamp && !isNaN(doorTimestamp.getTime())) {
        document.getElementById('door-time-value').textContent =
            doorTimestamp.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) +
            ' / ' + doorTimestamp.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    } else {
        document.getElementById('door-time-value').textContent = 'Time N/A';
    }
}

/** Memperbarui data Shock Event terakhir dan Grafik Riwayat */
function displayShockEvent(shockEvents) {
    const shockCard = document.getElementById('shock-card');
    const shockDescElement = document.getElementById('shock_description-value');

    // --- 1. RESET/HANDLE NO DATA ---
    if (!shockEvents || shockEvents.length === 0) {
        shockDescElement.textContent = 'Belum ada event guncangan.';
        shockDescElement.classList.remove('text-error');
        shockDescElement.classList.add('text-warning');
        shockCard.classList.remove('shock-active'); // Hapus class active
        document.getElementById('shock_intensity-value').textContent = '--';
        document.getElementById('shock-location-value').textContent = '--, --';
        document.getElementById('shock-time-value').textContent = '--';
        document.getElementById('shock_axis-value').textContent = '--';

        // Kosongkan Chart
        shockChart.data.labels = Array(historyLimit).fill('');
        shockChart.data.datasets[0].data = Array(historyLimit).fill(0);
        shockChart.update();
        return;
    }

    // Data shock dari API Anda sudah terurut terbaru di indeks [0]
    const lastShock = shockEvents[0];

    // --- 2. Update Card Detail (Latest Event) ---

    shockDescElement.textContent = lastShock.shock_description || 'Guncangan Terdeteksi!';
    // Atur warna teks menjadi error (merah)
    shockDescElement.classList.add('text-error');
    shockDescElement.classList.remove('text-warning');

    const intensity = lastShock.shock_intensity ? parseInt(lastShock.shock_intensity) : '--';
    document.getElementById('shock_intensity-value').textContent = intensity;

    document.getElementById('shock_axis-value').textContent = lastShock.shock_axis || '--';

    const shockLat = parseFloat(lastShock.latitude);
    const shockLon = parseFloat(lastShock.longitude);
    document.getElementById('shock-location-value').textContent =
        (!isNaN(shockLat) && !isNaN(shockLon)) ? `${shockLon.toFixed(4)}, ${shockLat.toFixed(4)}` : '--, --';

    const shockTime = new Date(lastShock.event_time).toLocaleString('id-ID');
    document.getElementById('shock-time-value').textContent = shockTime;

    // KRUSIAL: Tambahkan class shock-active untuk styling border di CSS
    shockCard.classList.add('shock-active');

    // --- 3. Update Chart History ---
    const chartEvents = shockEvents.slice(0, historyLimit);

    const chartLabels = chartEvents
        .map(e => new Date(e.event_time).toLocaleTimeString('id-ID'))
        .reverse();

    const chartData = chartEvents
        .map(e => parseInt(e.shock_intensity))
        .reverse();

    shockChart.data.labels = chartLabels;
    shockChart.data.datasets[0].data = chartData;
    shockChart.update();
}

// ========================================================================
// --- FUNGSI RIWAYAT MODAL (LOCAL STORAGE) ---
// ========================================================================

/** Mengisi tabel modal dari data di localStorage */
function updateHistoryTables() {
    // Update Tabel Door
    const doorTable = document.getElementById('doorHistoryTableBody');
    if (doorHistory.length > 0) {
        doorTable.innerHTML = doorHistory.map((item, index) => formatDoorHistoryRow(item, index + 1)).join('');
    } else {
        doorTable.innerHTML = '<tr><td colspan="5" class="text-center text-muted">Belum ada data riwayat.</td></tr>';
    }

    // Update Tabel Shock
    const shockTable = document.getElementById('shockHistoryTableBody');
    if (shockHistory.length > 0) {
        shockTable.innerHTML = shockHistory.map((item, index) => formatShockHistoryRow(item, index + 1)).join('');
    } else {
        shockTable.innerHTML = '<tr><td colspan="7" class="text-center text-muted">Belum ada data riwayat.</td></tr>';
    }
}

/** Fungsi Formatter untuk Data Cycle Count (Door Events) */
function formatDoorHistoryRow(data, index) {
    const time = new Date(data.event_time).toLocaleString('id-ID');

    // PERBAIKAN KRITIS UNTUK DOOR HISTORY
    const latValue = parseFloat(data.latitude);
    const lonValue = parseFloat(data.longitude);

    const lat = latValue !== 0 && !isNaN(latValue) ? latValue.toFixed(6) : 'N/A';
    const lon = lonValue !== 0 && !isNaN(lonValue) ? lonValue.toFixed(6) : 'N/A';

    return `
         <tr>
                 <td>${index}</td>
                 <td>${data.open_count}</td>
                 <td>${lat}</td>
                 <td>${lon}</td>
                 <td>${time}</td>
         </tr>
         `;
}

/** Fungsi Formatter untuk Data Shock Events */
function formatShockHistoryRow(data, index) {
    // Menggunakan event_time, shock_intensity, shock_axis, shock_description dari data Anda
    const time = new Date(data.event_time).toLocaleString('id-ID');

    // PERBAIKAN KRITIS: Konversi latitude/longitude menjadi Float terlebih dahulu!
    const latValue = parseFloat(data.latitude);
    const lonValue = parseFloat(data.longitude);

    const lat = latValue !== 0 && !isNaN(latValue) ? latValue.toFixed(6) : 'N/A';
    const lon = lonValue !== 0 && !isNaN(lonValue) ? lonValue.toFixed(6) : 'N/A';
    const desc = data.shock_description || '-';

    return `
        <tr>
                <td>${index}</td>
                <td>${data.shock_intensity}</td>
                <td>${data.shock_axis || '-'}</td>
                <td>${desc}</td>
                <td>${lat}</td>
                <td>${lon}</td>
                <td>${time}</td>
        </tr>
        `;
}

// ========================================================================
// --- FUNGSI UTAMA: KONEKSI MQTT HIVEMQ ---
// ========================================================================

function startMQTT() {
    const statusElement = document.getElementById('status');
    statusElement.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Menghubungkan ke HiveMQ...`;
    statusElement.style.color = '#f0f0f0';

    const mqttClient = mqtt.connect(`${broker.protocol}://${broker.host}:${broker.port}${broker.path}`, {
        clientId: 'web_' + Math.random().toString(16).substr(2, 8),
        username: broker.username,
        password: broker.password,
        clean: true
    });

    mqttClient.on('connect', () => {
        console.log("Connected to HiveMQ Cloud!");
        statusElement.innerHTML = `<i class="fas fa-check-circle"></i> Connected to Cloud (HiveMQ)`;
        statusElement.style.color = ACCENT_COLOR;

        mqttClient.subscribe(MQTT_TOPIC, (err) => {
            if (!err) console.log(`Subscribed to ${MQTT_TOPIC}`);
        });

        isInitialLoad = false;

        // Tampilkan data riwayat awal dari localStorage
        if (shockHistory.length > 0) displayShockEvent(shockHistory);
        if (doorHistory.length > 0) displayDoorCountDetail(doorHistory[0]);
        updateHistoryTables();
    });

    mqttClient.on('error', (err) => {
        console.error("MQTT Error: ", err);
        statusElement.innerHTML = `🔴 Connection Error: ${err.message}`;
        statusElement.style.color = RED_COLOR;
    });

    mqttClient.on('message', (topic, message) => {
        try {
            const data = JSON.parse(message.toString());
            console.log("Data Received:", data);

            // Berikan waktu lokal untuk event yang baru diterima
            data.event_time = new Date().toISOString();

            if (data.type === 'periodic') {
                displayPeriodicData(data);
            }
            else if (data.type === 'shock') {
                shockHistory.unshift(data);
                if (shockHistory.length > 20) shockHistory.pop(); // Batasi 20 data riwayat
                localStorage.setItem('shock_history', JSON.stringify(shockHistory));
                displayShockEvent(shockHistory);
                updateHistoryTables();
            }
            else if (data.type === 'door') {
                doorHistory.unshift(data);
                if (doorHistory.length > 20) doorHistory.pop();
                localStorage.setItem('door_history', JSON.stringify(doorHistory));
                displayDoorCountDetail(data);
                updateHistoryTables();
            }
        } catch (e) {
            console.error("Error parsing message", e);
        }
    });
}

// ========================================================================
// --- LOGIC RESPONSIVITAS BARU (PERBAIKAN) ---
// ========================================================================

const mapContainer = document.getElementById('mapid');
// mapCardContainer tidak diperlukan karena kita menggunakan .map-container langsung
const toggleMapBtn = document.getElementById('toggleMapBtn');
const coordinateOverlay = document.querySelector('.coordinate-overlay');

/**
 * Menyembunyikan Peta secara default di layar kecil untuk menghemat ruang.
 * Peta hanya ditampilkan saat tombol toggle diklik.
 * LOGIKA INI DIPERBAIKI UNTUK MENGGUNAKAN map.invalidateSize() DENGAN BENAR.
 */
function checkMapVisibility() {
    // 992px adalah breakpoint 'lg' di Bootstrap
    const isMobile = window.innerWidth < 992;

    // Jika ini adalah tampilan mobile
    if (isMobile) {
        // Saat pertama kali beralih ke mobile, sembunyikan peta
        if (mapContainer.style.display !== 'block') { // Jika bukan sedang dibuka secara paksa oleh user
            mapContainer.style.display = 'none';
            coordinateOverlay.style.display = 'none';
            toggleMapBtn.innerHTML = '<i class="fas fa-map"></i> Tampilkan Peta';
        }
    }

    // Jika ini tampilan desktop (atau kembali dari mobile ke desktop)
    else {
        // Pada desktop, selalu tampilkan peta
        mapContainer.style.display = 'block';
        coordinateOverlay.style.display = 'block';
        // Penting: Invalidate size hanya dipanggil di desktop
        // atau setelah map ditampilkan di mobile, agar tampil sempurna
        map.invalidateSize();
    }
}

/**
 * Toggle Peta saat tombol diklik (hanya di mobile)
 */
if (toggleMapBtn) {
    toggleMapBtn.addEventListener('click', () => {
        const isHidden = mapContainer.style.display === 'none';

        if (isHidden) {
            // Tampilkan Peta
            mapContainer.style.display = 'block';
            coordinateOverlay.style.display = 'block';
            toggleMapBtn.innerHTML = '<i class="fas fa-map-marked-alt"></i> Sembunyikan Peta';

            if (window.map) {
                window.map.invalidateSize();

                if (deviceMarker) {
                    window.map.panTo(deviceMarker.getLatLng());
                }
            }

        } else {
            // Sembunyikan Peta
            mapContainer.style.display = 'none';
            coordinateOverlay.style.display = 'none';
            toggleMapBtn.innerHTML = '<i class="fas fa-map"></i> Tampilkan Peta';
        }
    });
}


// --- Panggil Fungsi Utama untuk Memulai Dashboard ---
document.addEventListener('DOMContentLoaded', () => {
    checkMapVisibility(); // Cek visibilitas peta saat load awal

    // Inisialisasi Tabel Riwayat
    updateHistoryTables();

    // Mulai koneksi MQTT
    startMQTT();
});

window.addEventListener('resize', function () {
    checkMapVisibility(); // Cek kembali saat ukuran window berubah
});

// --- EVENT LISTENERS ---

// 1. Modal Riwayat Cycle Count
document.getElementById('doorHistoryModal').addEventListener('show.bs.modal', function () {
    updateHistoryTables();
});

// 2. Modal Riwayat Shock Events
document.getElementById('shockHistoryDetailModal').addEventListener('show.bs.modal', function () {
    updateHistoryTables();
});