import './assets/wind.css'
import './assets/theme-dark.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './router'
// @ts-ignore plain JS module
import { installAppUpdates } from '@/utils/appUpdate'
import modal from '@customizer/modal-x'
import vFocus from '@/directives/vFocus'
import vPrivilage from '@/directives/vPrivilage'
import vRipple from '@/directives/vRipple'
import toast from '@/toast'
import { initTheme } from '@/composables/useTheme'
import { installFloatingMenus } from '@/utils/floatingMenus'

initTheme()
installFloatingMenus()


const app = createApp(App)

app.use(createPinia())
app.use(router)
installAppUpdates(router)
app.use(modal)
app.use(toast)
app.directive('focus', vFocus)
app.directive('privilage', vPrivilage)
app.directive('ripple', vRipple)

app.mount('#app')

