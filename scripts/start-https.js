process.env.USE_HTTPS = 'true';
if (!process.env.PORT) {
  process.env.PORT = '3443';
}

require('../server');
