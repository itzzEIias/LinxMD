module.exports = {
  apps: [{
    name: "linxmd",
    script: "./start-v7.js",
    cwd: __dirname,
    instances: 1,
    exec_mode: "fork",
    autorestart: true,
    watch: false,
    max_memory_restart: "500M",
    restart_delay: 3000,
    time: true,
    env: {
      NODE_ENV: "production"
    }
  }]
};
