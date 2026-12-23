const fs = require("node:fs");
const meta = require("../node_modules/meta.json");
const packages = new Set();
for (const path of Object.keys(meta.inputs)) {
  if (!path.startsWith("node_modules/")) continue;
  const parts = path.split("/");
  packages.add(parts.slice(0, parts[1].startsWith("@") ? 3 : 2).join("/"));
}
const entries = [...packages].sort().map((dir) => {
  const file = fs
    .readdirSync(dir)
    .find((x) => /^licen[cs]e(\.md|\.txt)?$/i.test(x));
  if (!file) throw Error("Missing license for " + dir);
  const { name, version } = JSON.parse(fs.readFileSync(dir + "/package.json"));
  return (
    name + " " + version + "\n" + fs.readFileSync(dir + "/" + file, "utf8")
  );
});
fs.writeFileSync("public/THIRD_PARTY.txt", entries.join("\n\n"));
