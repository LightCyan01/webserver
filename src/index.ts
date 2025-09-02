import express from "express";

const app = express();
app.use(middlewareLogResponses);

app.use("/app", express.static("./src/app"));
app.get("/healthz", handlerReadiness);

function handlerReadiness(req: express.Request, res: express.Response) {
  res.set("Content-Type", "text/plain; charset=utf-8");
  res.status(200).send("OK");
}

function middlewareLogResponses(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  res.on("finish", () => {
    if (res.statusCode < 200 || res.statusCode >= 400) {
      console.log(
        `[NON-OK] ${req.method} ${req.url} - Status: ${res.statusCode}`
      );
    }
  });
  next();
}

app.listen(8080, () => {
  console.log("Server is running on port 8080");
});
