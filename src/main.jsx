import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { installFetchLoadingTracker } from "./utils/loadingTracker";
import "./index.css";

installFetchLoadingTracker();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
