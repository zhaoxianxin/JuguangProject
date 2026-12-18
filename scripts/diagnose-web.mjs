import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true});const page=await browser.newPage();page.on('console',m=>{if(m.type()==='error')console.log(m.text())});page.on('requestfailed',r=>console.log('REQUEST FAILED',r.url().split('?')[0],r.failure()?.errorText));await page.goto('http://127.0.0.1:8082');await page.waitForTimeout(4000);await browser.close();
