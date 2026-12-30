import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { AvisoVersao } from './AvisoVersao.jsx'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
    <AvisoVersao />
  </React.StrictMode>,
)
