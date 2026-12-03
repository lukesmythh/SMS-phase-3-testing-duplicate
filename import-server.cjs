const http = require('http');
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');

http
  .createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');

    if (req.method !== 'POST' || req.url !== '/import') {
      res.setHeader('Content-Type', 'text/html');
res.end(fs.readFileSync('import-zip.html', 'utf8'));
      return;
    }

    try {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }

      const zip = await JSZip.loadAsync(Buffer.concat(chunks));

      for (const [name, entry] of Object.entries(zip.files)) {
        if (entry.dir) continue;

        const target = path.resolve(name);

        if (!target.startsWith(process.cwd() + path.sep)) {
          throw new Error('Invalid file path');
        }

        if (
          !/^(src\/|public\/|index\.html$|package\.json$|package-lock\.json$|\.gitignore$)/.test(
            name
          )
        ) {
          continue;
        }

        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, await entry.async('nodebuffer'));
      }

      res.end('Project imported successfully!');
    } catch (error) {
      res.statusCode = 500;
      res.end(error.message);
    }
  })
  .listen(3001, () => {
    console.log('ZIP import server running on port 3001');
  });
