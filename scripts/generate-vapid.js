const webPush = require('web-push');

const keys = webPush.generateVAPIDKeys();

console.log('VAPID keys generated successfully:');
console.log('VAPID_PUBLIC_KEY=' + keys.publicKey);
console.log('VAPID_PRIVATE_KEY=' + keys.privateKey);
console.log('');
console.log('Copy both keys into your .env file.');
