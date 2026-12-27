// node:sqlite viene con Node 24: no hay dependencias que instalar.
module.exports = {
  apps: [{
    name: 'que-ver', script: 'server.js', cwd: __dirname, exec_mode: 'fork', instances: 1,
    interpreter: process.execPath,   // el Node 24 con el que se lanzó pm2
    restart_delay: 3000, max_restarts: 10, min_uptime: '15s', time: true, merge_logs: true, windowsHide: true,
  }],
}
