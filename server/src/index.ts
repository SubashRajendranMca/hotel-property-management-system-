import 'dotenv/config';
import { createServerApp } from './app.ts';

const port = Number.parseInt(process.env.PORT || '4000', 10);
const app = createServerApp();

app.listen(port, '0.0.0.0', () => {
  console.log(`Chola Grand Residency PMS API listening on http://0.0.0.0:${port}`);
});
