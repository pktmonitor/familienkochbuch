import { createApp } from 'vue'
import './styles/tokens.css'
import './style.css'
import { applyDisplaySettings, loadDisplaySettings } from './services/display-settings'
import App from './App.vue'

applyDisplaySettings(loadDisplaySettings())
createApp(App).mount('#app')
