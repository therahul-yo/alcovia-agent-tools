import { buildApp } from './app.ts';
const address = await buildApp().listen({ port: Number(process.env.PORT ?? 3000), host: '127.0.0.1' });
console.log('Listening on ' + address);
