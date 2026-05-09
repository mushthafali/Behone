#include <TinyGPSPlus.h>
#include <Wire.h>
#include <MPU6050.h>
#include <WiFi.h>
#include <PubSubClient.h>

// ===== GPS & Limit Switch =====
TinyGPSPlus gps;
#define gpsSerial Serial2
#define SWITCH_PIN 15
bool lastState = HIGH;
unsigned long openCount = 0;

// ===== MPU6050 =====
MPU6050 mpu;
int16_t ax, ay, az, gx, gy, gz;

#define WIFI_SSID  "esp32"   // GANTI dengan WiFi Anda
#define WIFI_PASS  "12345678" // GANTI dengan Password WiFi Anda

// ===== KONFIGURASI HIVEMQ CLOUD =====
#define MQTT_SERVER  "52b2f3195b8c46cc8cc6946d9592bca7.s1.eu.hivemq.cloud"  // GANTI dengan URL Cluster Anda
#define MQTT_PORT  8883
#define MQTT_USER  "kbthebat" // GANTI dengan MQTT Username Anda
#define MQTT_PASS  "Kbt_hebat1" // GANTI dengan MQTT Password Anda

// Definisikan TOPIC Kustom untuk Web Dashboard
#define MQTT_TOPIC "vts/data/esp32" 

// Client ID
#define MQTT_CLIENTID "projectbehone_esp32" 
// =======================================================

#include <WiFiClientSecure.h>
WiFiClientSecure wifiClient;
PubSubClient client(wifiClient);

// ===== Interval publish =====
unsigned long lastSend = 0;
const unsigned long PERIODIC_INTERVAL = 10000UL; // 10 detik

// ===== Shock detection =====
const int32_t SHOCK_THRESHOLD = 1500;    
const unsigned long SHOCK_COOLDOWN_MS = 2000UL;
int32_t prev_ax = 0, prev_ay = 0, prev_az = 0;
unsigned long lastShockAt = 0;

// ===== Reconnect MQTT (HiveMQ Cloud TLS) =====
void reconnectMQTT() {
 while (!client.connected()) {
 Serial.print("Connecting to HiveMQ Cloud...");
 
 // HiveMQ Cloud WAJIB menggunakan Username & Password
 if (client.connect(MQTT_CLIENTID, MQTT_USER, MQTT_PASS)) { 
  Serial.println("MQTT Connected!");
 } else {
  Serial.print("MQTT failed. State: ");
  Serial.println(client.state());
  Serial.println("Retrying in 5 seconds...");
  delay(5000);
 }
 }
}

// ===== WIB Time string from GPS (TIDAK BERUBAH) =====
String gpsTimeWIB() {
 if (!gps.time.isValid()) return "Invalid";
 int hour = gps.time.hour() + 7;
 if (hour >= 24) hour -= 24;
 char buf[16];
 snprintf(buf, sizeof(buf), "%02d:%02d:%02d", hour, gps.time.minute(), gps.time.second());
 return String(buf) + " WIB";
}

// ===== Setup =====
void setup() {
 Serial.begin(115200);

 // Reset WiFi state agar koneksi lebih stabil
 WiFi.mode(WIFI_STA);
 WiFi.disconnect();
 delay(100);

 WiFi.begin(WIFI_SSID, WIFI_PASS);
 Serial.print("Connecting WiFi");
 while (WiFi.status() != WL_CONNECTED) {
 Serial.print(".");
 delay(500);
 }
 Serial.println("\nWiFi connected");

 // Tambahkan ini agar ESP32 bisa connect ke SSL/TLS port 8883 tanpa ngecek sertifikat (Root CA)
 wifiClient.setInsecure();
 client.setServer(MQTT_SERVER, MQTT_PORT);

 gpsSerial.begin(9600, SERIAL_8N1, 16, 17);
 pinMode(SWITCH_PIN, INPUT_PULLUP);

 Wire.begin(10, 11);
 Wire.setClock(400000);
 mpu.initialize();
 if (mpu.testConnection()) Serial.println("MPU6050 Connected");
 else Serial.println("MPU6050 Connection Failed");

 mpu.getMotion6(&ax, &ay, &az, &gx, &gy, &gz);
 prev_ax = ax; prev_ay = ay; prev_az = az;
}

// ===== Loop (TIDAK BERUBAH) =====
void loop() {
 if (!client.connected()) reconnectMQTT();
 client.loop();

 while (gpsSerial.available() > 0) gps.encode(gpsSerial.read());
 mpu.getMotion6(&ax, &ay, &az, &gx, &gy, &gz);

 detectShockIfAny();

 bool state = digitalRead(SWITCH_PIN);
 if (state != lastState) {
 delay(50);
 state = digitalRead(SWITCH_PIN);

 if (state != lastState) {
  lastState = state;
  if (state == HIGH) sendDoorOpenEvent();
 }
 }

 if (millis() - lastSend >= PERIODIC_INTERVAL) {
 lastSend = millis();
 publishPeriodicTelemetry();
 }

 delay(10);
}

// =======================================================
// >>>>> PERUBAHAN MINOR DI SINI: MENGGANTI TOPIC PUBLISH <<<<<
// =======================================================

// ===== Publish periodic telemetry =====
void publishPeriodicTelemetry() {
 if (!gps.location.isValid()) return;

 
  String payload = "{";
  payload += "\"type\":\"periodic\",";
  payload += "\"accelx\":" + String(ax) + ","; 
  payload += "\"accely\":" + String(ay) + ","; 
  payload += "\"accelz\":" + String(az) + ","; 
  payload += "\"gyrox\":" + String(gx) + ","; 
  payload += "\"gyroy\":" + String(gy) + ",";  
  payload += "\"gyroz\":" + String(gz) + ",";  
  payload += "\"latitude\":" + String(gps.location.lat(), 6) + ","; 
  payload += "\"longitude\":" + String(gps.location.lng(), 6);
  payload += "}";

 // GANTI: Mengirim ke Topic Kustom untuk Node-RED
 client.publish(MQTT_TOPIC, payload.c_str());
 Serial.println("Periodic telemetry sent!");
}

// ===== Kirim event pintu terbuka =====
void sendDoorOpenEvent() {
 openCount++;

 if (!gps.location.isValid()) return;

 String timeStr = gpsTimeWIB();
  String payload = "{";
  payload += "\"type\":\"door\",";
  payload += "\"open_count\":" + String(openCount) + ",";
  payload += "\"latitude\":" + String(gps.location.lat(), 6) + ",";
  payload += "\"longitude\":" + String(gps.location.lng(), 6) + ",";
  payload += "\"event_time\":\"" + gpsTimeWIB() + "\""; 
  payload += "}";

 // GANTI: Mengirim ke Topic Kustom untuk Node-RED
 client.publish(MQTT_TOPIC, payload.c_str());
 Serial.println("Door Open Event sent!");
}

// ===== Deteksi shock & kirim event =====
void detectShockIfAny() {
 unsigned long now = millis();

 // cooldown shock supaya tidak spam
 if (now - lastShockAt < SHOCK_COOLDOWN_MS) return;

 // hitung delta perubahan percepatan
 int32_t dax = abs((int32_t)ax - prev_ax);
 int32_t day = abs((int32_t)ay - prev_ay);
 int32_t daz = abs((int32_t)az - prev_az);

 // update nilai sebelumnya
 prev_ax = ax;
 prev_ay = ay;
 prev_az = az;

 // tentukan sumbu guncangan terbesar
 int32_t maxDelta = dax;
 String axis = "X";
 if (day > maxDelta) { maxDelta = day; axis = "Y"; }
 if (daz > maxDelta) { maxDelta = daz; axis = "Z"; }

 // jika guncangan kuat -> kirim telemetry event shock
 if (maxDelta > SHOCK_THRESHOLD) {
 lastShockAt = now;

 String explanation;
 if (axis == "X") explanation = "Guncangan ke arah depan/belakang";
 if (axis == "Y") explanation = "Guncangan ke arah kiri/kanan";
 if (axis == "Z") explanation = "Guncangan vertikal (atas/bawah)";

 String payload = "{";
 payload += "\"type\":\"shock\",";
 payload += "\"shock_intensity\":" + String(maxDelta) + ",";
 payload += "\"shock_axis\":\"" + axis + "\",";
 payload += "\"shock_description\":\"" + explanation + "\",";
 payload += "\"latitude\":" + String(gps.location.lat(), 6) + ",";
 payload += "\"longitude\":" + String(gps.location.lng(), 6) + ",";
 payload += "\"event_time\":\"" + gpsTimeWIB() + "\""; 
 payload += "}";

 
 client.publish(MQTT_TOPIC, payload.c_str());
 Serial.println("Shock Event sent!");
 }
}