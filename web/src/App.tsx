import { lazy, Suspense } from "react";
import { Routes, Route } from "react-router-dom";

// Each surface is its own chunk: a parent on a phone never downloads the admin panel,
// and a problem in one surface can't take down the others.
const AdminApp = lazy(() => import("./admin/AdminApp"));       // /admin/*
const ParentForm = lazy(() => import("./parent/ParentForm"));  // /form/:token
const StudentApp = lazy(() => import("./student/StudentApp")); // /student (mock phone app)
const Landing = lazy(() => import("./landing/Landing"));       // /
const HowItWorks = lazy(() => import("./landing/HowItWorks")); // /how-it-works (visual explainer for the Loom)

export default function App() {
  return (
    <Suspense fallback={null}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/admin/*" element={<AdminApp />} />
        <Route path="/form/:token" element={<ParentForm />} />
        <Route path="/student/*" element={<StudentApp />} />
        <Route path="/how-it-works" element={<HowItWorks />} />
      </Routes>
    </Suspense>
  );
}
