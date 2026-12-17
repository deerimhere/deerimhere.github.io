// Optional build tool. Install Playwright and its Chromium browser, then run
// node tools/render.cjs. The static site uses only the generated WebP files.
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const site = path.join(__dirname,'..');
function save(name,url){
  if(!url.startsWith('data:image/webp;base64,')) throw Error('WebP export failed');
  fs.writeFileSync(path.join(site,'art',name+'.webp'),Buffer.from(url.split(',')[1],'base64'));
}
(async()=>{
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || undefined});
  try {
    const page=await browser.newPage();
    await page.addStyleTag({path:path.join(site,'style.css')});
    await page.addScriptTag({path:path.join(__dirname,'terrain.js')});
    fs.mkdirSync(path.join(site,'art'),{recursive:true});
    for(const theme of ['light','dark']){
      for(const view of ['relief','contours','points']){
        save(view+'-'+theme,await page.evaluate(args=>renderView(...args),[view,theme]));
      }
    }
    const [elevation,land]=await page.evaluate(()=>thumbnails());
    save('elevation',elevation);
    save('land-cover',land);
  } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
