const { readdirSync, statSync } = require('fs');
const { join } = require("path");
const Router = require('../utils/falcor-router');

const regex = /routes?.js$/;

const getAllFiles = function(dirPath, arrayOfFiles) {
    let files = readdirSync(dirPath)
    arrayOfFiles = arrayOfFiles || []
    files.forEach(function(file) {
        if (statSync(join(dirPath, file)).isDirectory()) {
          getAllFiles(dirPath + "/" + file, arrayOfFiles)
        } else {
        	arrayOfFiles.push(join(dirPath, file))
        }
    })
    return arrayOfFiles
}

const routeFiles = getAllFiles(__dirname)
    .filter(file => regex.test(file))
    .reduce((routes, file) => routes.concat(require(file)), []);

// Every route's get / set / call timed by its pattern (telemetry/falcor.js; plat_observability E3)
const BaseRouter = Router.createClass(require('../telemetry/falcor').wrapRoutes(routeFiles));

class falcorRoutes extends BaseRouter {
  constructor(config) {
    super({ maxPaths: 10_000_000 });
    this.user = config.user;
    this.subdomain = config.subdomain || '';
    // The site the request comes from (`dms_app`, requestUser.js requestApp): logs, and external reads' admin check.
    this.requestApp = config.requestApp || null;
    this.reqMeta = config.reqMeta || null;
  }
}

module.exports = (config = {}) => new falcorRoutes(config);
