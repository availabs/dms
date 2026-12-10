import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import dms from '@availabs/dms/vite'

// dms() carries what building on @availabs/dms needs. Add your own settings beside it.
export default defineConfig({
  plugins: [react(), tailwindcss(), dms()],
})
