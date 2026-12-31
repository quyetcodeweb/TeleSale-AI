import fs from "node:fs";
for (const path of [".", "apps/api", "apps/web"]) {
  const pkg = JSON.parse(fs.readFileSync(path + "/package.json"));
  for (const [name, version] of Object.entries({
    ...pkg.dependencies,
    ...pkg.devDependencies,
  })) {
    if (version.startsWith("workspace:")) continue;
    const dep = JSON.parse(
      fs.readFileSync(path + "/node_modules/" + name + "/package.json"),
    );
    if (dep.version !== version || !dep.license) throw new Error(name);
    console.log([name, version, dep.license].join(" | "));
  }
}
