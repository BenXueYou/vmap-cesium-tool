import { createReadStream } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";

const URL_PREFIX = "/local-white-models/";

function isInside(root, filename) {
  const path = relative(root, filename);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

async function readCatalog(root) {
  let manifestText;
  try {
    manifestText = await readFile(resolve(root, "split-manifest.json"), "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    manifestText = await readFile(resolve(root, "资料记录/split-manifest.json"), "utf8");
  }

  const manifest = JSON.parse(manifestText);
  const models = await Promise.all(manifest.packages.map(async (item) => {
    try {
      const entry = await stat(resolve(root, item.entry));
      if (!entry.isFile()) return null;
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }

    const report = JSON.parse(await readFile(resolve(root, item.directory, "report.json"), "utf8"));
    return {
      id: item.sourceLayer,
      name: item.province,
      buildings: item.accepted,
      url: `${URL_PREFIX}${item.entry.split("/").map(encodeURIComponent).join("/")}`,
      focus: [report.focus.longitude, report.focus.latitude],
    };
  }));
  return models.filter((model) =>
    model !== null,
  );
}

function createMiddleware(directory) {
  const root = resolve(directory);
  return async (request, response, next) => {
    const pathname = (request.url || "").split("?")[0];
    if (!pathname.startsWith(URL_PREFIX)) return next();
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" });
      response.end();
      return;
    }

    try {
      if (pathname === `${URL_PREFIX}catalog.json`) {
        const body = JSON.stringify(await readCatalog(root));
        response.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        response.end(request.method === "HEAD" ? undefined : body);
        return;
      }

      const asset = decodeURIComponent(pathname.slice(URL_PREFIX.length));
      if (!/^[^/\\]+\/(?:tileset\.json|tiles\/[^/\\]+\.glb)$/.test(asset)) {
        response.writeHead(404);
        response.end();
        return;
      }

      const filename = resolve(root, asset);
      const [resolvedRoot, resolvedFile] = await Promise.all([realpath(root), realpath(filename)]);
      if (!isInside(resolvedRoot, resolvedFile)) {
        response.writeHead(403);
        response.end();
        return;
      }

      const info = await stat(resolvedFile);
      if (!info.isFile()) {
        response.writeHead(404);
        response.end();
        return;
      }

      response.writeHead(200, {
        "Content-Type": asset.endsWith(".glb") ? "model/gltf-binary" : "application/json; charset=utf-8",
        "Content-Length": info.size,
        "Cache-Control": "no-cache",
      });
      if (request.method === "HEAD") {
        response.end();
        return;
      }

      await pipeline(createReadStream(resolvedFile), response);
    } catch (error) {
      if (response.headersSent) {
        response.destroy();
        return;
      }

      const status = error instanceof URIError ? 400 : 404;
      response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ message: "无法读取建筑白模，请检查本机数据目录后重试。" }));
    }
  };
}

export function localWhiteModels(directory) {
  const middleware = createMiddleware(directory);
  return {
    name: "playground-local-white-models",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
