import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import ErrorBoundary from './components/ErrorBoundary';
import './index.css';
import App from './App';

// Photos uploaded before uploads moved to MongoDB were saved on the server's
// temporary disk and are permanently gone. Their database records still point
// at /uploads/..., so those <img> tags 404. Rather than showing a broken-image
// icon, swap in a neutral placeholder. (Re-uploading a photo fixes it for
// good.) The error event does not bubble, so it is caught in the capture phase.
const MISSING_PHOTO =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">' +
        '<rect width="400" height="300" fill="#1f2937"/>' +
        '<path d="M60 230l90-110 60 70 40-45 90 85z" fill="#374151"/>' +
        '<circle cx="290" cy="90" r="24" fill="#374151"/>' +
        '<text x="200" y="265" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#9ca3af">Photo unavailable</text>' +
        '</svg>'
    );
document.addEventListener(
    'error',
    (event) => {
        const el = event.target;
        if (el && el.tagName === 'IMG' && el.src && el.src.includes('/uploads/') && el.src !== MISSING_PHOTO) {
            el.src = MISSING_PHOTO;
        }
    },
    true
);

const container = document.getElementById('root');

if (!container) {
    throw new Error('Root container missing in index.html');
}

const root = ReactDOM.createRoot(container);
root.render(
    <React.StrictMode>
        <ErrorBoundary>
            <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
                <ThemeProvider>
                    <App />
                </ThemeProvider>
            </BrowserRouter>
        </ErrorBoundary>
    </React.StrictMode>
);