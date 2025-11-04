import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';

// Use the standard createRoot method to render the App component
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);