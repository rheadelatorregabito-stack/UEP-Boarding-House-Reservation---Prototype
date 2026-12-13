/* Development only (npm start / npm run dev): the React dev server on port 3000 forwards every /api request
   to the Express API on http://localhost:5000. The browser then talks to one address only, so the whole
   app works through any URL that reaches port 3000: http://localhost:3000, http://192.168.x.x:3000 from a
   phone on the same Wi-Fi, or a VS Code Dev Tunnel (https://….devtunnels.ms).

   This file is used instead of "proxy" in package.json because that setting makes the dev server refuse
   other host names ("Invalid Host header"), which would block tunnel links. Create React App loads this
   file by itself; it is not part of the production build. Set API_PROXY_TARGET to forward elsewhere. */
const { createProxyMiddleware } = require('http-proxy-middleware');

module.exports = function setupProxy(app) {
  app.use(createProxyMiddleware('/api', {
    target: process.env.API_PROXY_TARGET || 'http://localhost:5000',
    changeOrigin: true,
    xfwd: true, // X-Forwarded-For: the API sees each device's own address (rate limits per device)
    logLevel: 'warn',
    onError: (error, req, res) => {
      // Express isn't running: answer like the API would, so the app shows its "Can't reach the server" message.
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Can’t reach the server. Run "npm run server" and make sure MySQL is started in XAMPP.' }));
    },
  }));
};
