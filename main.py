import sys
import requests
from datetime import datetime, timedelta
from PyQt5.QtWidgets import (
    QApplication, QWidget, QLabel, QLineEdit, QPushButton,
    QVBoxLayout, QComboBox, QMessageBox
)
from PyQt5.QtCore import Qt


class WeatherApp(QWidget):
    def __init__(self):
        super().__init__()
        self.api_key = "321a86bed1bbac71338dec7d6581d1dd"
        self.unit_is_fahrenheit = True

        #UI
        self.city_label = QLabel("Enter City Name:")
        self.city_input = QLineEdit()
        self.get_weather_button = QPushButton("Get Weather")
        self.refresh_button = QPushButton("Refresh")
        self.unit_button = QPushButton("Switch to °C")

        self.temperature_label = QLabel()
        self.emoji_label = QLabel()
        self.description_label = QLabel()
        self.details_label = QLabel()
        self.forecast_label = QLabel()
        self.time_label = QLabel()
        self.recent_dropdown = QComboBox()

        self.initUI()

    def initUI(self):
        self.setWindowTitle("Weather App")

        vbox = QVBoxLayout()
        vbox.addWidget(self.city_label)
        vbox.addWidget(self.city_input)
        vbox.addWidget(self.recent_dropdown)
        vbox.addWidget(self.get_weather_button)
        vbox.addWidget(self.refresh_button)
        vbox.addWidget(self.unit_button)
        vbox.addWidget(self.time_label)
        vbox.addWidget(self.temperature_label)
        vbox.addWidget(self.emoji_label)
        vbox.addWidget(self.description_label)
        vbox.addWidget(self.details_label)
        vbox.addWidget(self.forecast_label)
        self.setLayout(vbox)

        #Aligns everything to the center
        for widget in [
            self.city_label, self.city_input, self.time_label,
            self.temperature_label, self.emoji_label, self.description_label,
            self.details_label, self.forecast_label
        ]:
            widget.setAlignment(Qt.AlignCenter)

        #Load recent cities in the dropdown bar
        self.recent_dropdown.addItems(self.load_recent())

        #CSS
        self.setStyleSheet("""
            QWidget {
                background-color: #f0f0f0;
                color: black;
            }
            QLabel, QPushButton, QComboBox, QLineEdit {
                font-family: Calibri;
                color: black;
            }
            QLabel#city_label {
                font-size: 32px;
                font-style: italic;
            }
            QLineEdit {
                font-size: 26px;
                color: black;
                background-color: white;
                border: 1px solid #ccc;
                border-radius: 6px;
                padding: 4px;
            }
            QPushButton {
                font-size: 24px;
                font-weight: bold;
                color: black;
                background-color: #e6e6e6;
                border: 1px solid #aaa;
                border-radius: 10px;
                padding: 6px;
            }
            QPushButton:hover {
                background-color: #dcdcdc;
            }
            QLabel#temperature_label {
                font-size: 72px;
            }
            QLabel#emoji_label {
                font-size: 90px;
                font-family: 'Segoe UI Emoji';
            }
            QLabel#description_label {
                font-size: 36px;
            }
            QLabel#details_label, QLabel#forecast_label, QLabel#time_label {
                font-size: 22px;
            }
        """)



        #Button connections
        self.get_weather_button.clicked.connect(self.get_weather)
        self.refresh_button.clicked.connect(self.refresh_weather)
        self.unit_button.clicked.connect(self.toggle_unit)

        self.show()

    def toggle_unit(self):
        self.unit_is_fahrenheit = not self.unit_is_fahrenheit
        self.unit_button.setText("Switch to °F" if not self.unit_is_fahrenheit else "Switch to °C")
        if self.city_input.text():
            self.get_weather()

    def get_weather(self):
        city = self.city_input.text().strip() or self.recent_dropdown.currentText()
        if not city:
            QMessageBox.warning(self, "Input Error", "Please enter or select a city.")
            return

        url = f"https://api.openweathermap.org/data/2.5/weather?q={city}&appid={self.api_key}"
        forecast_url = f"https://api.openweathermap.org/data/2.5/forecast?q={city}&appid={self.api_key}"

        try:
            response = requests.get(url)
            response.raise_for_status()
            data = response.json()

            forecast_response = requests.get(forecast_url)
            forecast_data = forecast_response.json()

            if data["cod"] == 200:
                self.display_weather(data, forecast_data)
                self.save_city(city)

        except requests.exceptions.RequestException as e:
            self.display_error(f"Error: {e}")

    def refresh_weather(self):
        self.get_weather()

    def display_weather(self, data, forecast_data):
        temperature_k = data["main"]["temp"]
        if self.unit_is_fahrenheit:
            temperature = (temperature_k * 9 / 5) - 459.67
            temp_text = f"{temperature:.0f}°F"
        else:
            temperature = temperature_k - 273.15
            temp_text = f"{temperature:.0f}°C"

        weather_id = data["weather"][0]["id"]
        description = data["weather"][0]["description"].capitalize()
        humidity = data["main"]["humidity"]
        wind_speed = data["wind"]["speed"]
        timezone_offset = data["timezone"]

        # local time of area
        local_time = datetime.utcnow() + timedelta(seconds=timezone_offset)
        self.time_label.setText("Local Time: " + local_time.strftime("%I:%M %p"))

        # labels
        self.temperature_label.setText(temp_text)
        self.emoji_label.setText(self.get_weather_emoji(weather_id))
        self.description_label.setText(description)
        self.details_label.setText(f"Humidity: {humidity}% | Wind: {wind_speed} m/s")

        # 5 other forecast
        forecast_text = ""
        for item in forecast_data["list"][:5]:
            dt = datetime.strptime(item["dt_txt"], "%Y-%m-%d %H:%M:%S")
            temp_c = item["main"]["temp"] - 273.15
            forecast_text += f"{dt.strftime('%a %I%p')}: {temp_c:.1f}°C\n"
        self.forecast_label.setText("Forecast:\n" + forecast_text)

        #Dynamic background
        self.set_dynamic_background(weather_id)

    def display_error(self, message):
        self.temperature_label.setText(message)
        self.emoji_label.clear()
        self.description_label.clear()
        self.details_label.clear()
        self.forecast_label.clear()

    def set_dynamic_background(self, weather_id):
        if 200 <= weather_id <= 531:
            color = "#a3c1ad"  #rain
        elif 600 <= weather_id <= 622:
            color = "#e0f7fa"  #snow
        elif weather_id == 800:
            color = "#fff3cd"  #clear
        else:
            color = "#d6e0f0"  #cloudy

        self.setStyleSheet(f"""
            QWidget {{
                background-color: {color};
                color: black;
            }}
            QLabel, QPushButton, QComboBox, QLineEdit {{
                font-family: Calibri;
                color: black;
            }}
            QLabel#city_label {{
                font-size: 32px;
                font-style: italic;
            }}
            QLineEdit {{
                font-size: 26px;
                color: black;
                background-color: white;
                border: 1px solid #ccc;
                border-radius: 6px;
                padding: 4px;
            }}
            QPushButton {{
                font-size: 24px;
                font-weight: bold;
                color: black;
                background-color: #e6e6e6;
                border: 1px solid #aaa;
                border-radius: 10px;
                padding: 6px;
            }}
            QPushButton:hover {{
                background-color: #dcdcdc;
            }}
            QLabel#temperature_label {{
                font-size: 72px;
            }}
            QLabel#emoji_label {{
                font-size: 90px;
                font-family: 'Segoe UI Emoji';
            }}
            QLabel#description_label {{
                font-size: 36px;
            }}
            QLabel#details_label, QLabel#forecast_label, QLabel#time_label {{
                font-size: 22px;
            }}
        """)

    @staticmethod
    def get_weather_emoji(weather_id):
        if 200 <= weather_id <= 232:
            return "⛈"
        elif 300 <= weather_id <= 321:
            return "🌦"
        elif 500 <= weather_id <= 531:
            return "🌧"
        elif 600 <= weather_id <= 622:
            return "❄"
        elif 701 <= weather_id <= 741:
            return "🌫"
        elif weather_id == 762:
            return "🌋"
        elif weather_id == 771:
            return "💨"
        elif weather_id == 781:
            return "🌪"
        elif weather_id == 800:
            return "☀"
        elif 801 <= weather_id <= 804:
            return "☁"
        else:
            return ""

    def save_city(self, city):
        if city not in self.load_recent():
            with open("recent.txt", "a") as file:
                file.write(city + "\n")

    def load_recent(self):
        try:
            with open("recent.txt", "r") as file:
                cities = file.readlines()[-5:]
                return [c.strip() for c in cities]
        except FileNotFoundError:
            return []

if __name__ == "__main__":
    app = QApplication(sys.argv)
    weather_app = WeatherApp()
    sys.exit(app.exec_())
