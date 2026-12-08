import { Switch, Route, useLocation } from "wouter";
import { useEffect } from "react";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import Home from "@/pages/home";
import GoogleTemplatePickerPage from "@/pages/google-template-picker";
import DashboardPage from "@/pages/dashboard";
import ProjectsPage from "@/pages/projects";
import ProjectDetailPage from "@/pages/project-detail";
import NewProjectPage from "@/components/project-setup/new-project-page";
import ContactsPage from "@/pages/contacts";
import CompaniesPage from "@/pages/companies";
import FirmProfilePage from "@/pages/profile-firm";
import ContactProfilePage from "@/pages/profile-contact";
import NotFound from "@/pages/not-found";
import { useQuery } from "@tanstack/react-query";
import type { User } from "@shared/schema";
import { SiGoogle } from "react-icons/si";
import squareLogoLight from "@assets/studioarchsquare_1778640146834.png";
import squareLogoDark from "@assets/studioarchsquaredark_1778640849637.png";
import headerImgLight from "@assets/studioarchheader_1778640146833.png";
import headerImgDark from "@assets/studioarchheaderdark_1778640849637.png";
import archBg from "@assets/login_bg_architecture.png";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { useTheme } from "@/hooks/use-theme";
import { WorkspaceBoundary, WorkspaceProvider } from "@/lib/workspace";
import TeamSettingsPage from "@/pages/settings-team";
import StandardPhasesSettingsPage from "@/pages/settings-phases";
import InvitePage from "@/pages/invite";

function getPageTitle(location: string): string {
  if (location === "/" || location === "") return "Dashboard";
  if (location === "/projects/new") return "New Project";
  if (location.startsWith("/projects/")) return "Project";
  if (location === "/projects") return "Projects";
  if (location === "/companies") return "Companies";
  if (location === "/contacts") return "Contacts";
  if (location === "/doc-builder") return "Doc Builder";
  if (location === "/profile/firm") return "Firm";
  if (location === "/profile/contact") return "Contact";
  if (location === "/settings/team") return "Team";
  if (location === "/settings/phases") return "Standard Phases";
  if (location === "/invite") return "Invitation";
  return "";
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  const squareLogo = theme === "dark" ? squareLogoDark : squareLogoLight;
  const headerImg = theme === "dark" ? headerImgDark : headerImgLight;
  const [location, navigate] = useLocation();

  const { data: user, isLoading } = useQuery<User | null>({
    queryKey: ["/auth/user"],
    retry: false,
  });

  useEffect(() => {
    if (!user) {
      if (location === "/invite" && window.location.hash.length > 1) {
        try { sessionStorage.setItem("studio-pm-invite-token", decodeURIComponent(window.location.hash.slice(1))); } catch {}
        window.history.replaceState(null, "", "/invite");
      }
      return;
    }
    try {
      if (sessionStorage.getItem("studio-pm-invite-token") && location !== "/invite") navigate("/invite");
    } catch {}
  }, [user, location, navigate]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <div className="text-center">
          <img src={squareLogo} alt="Studio PM" className="w-16 h-16 mx-auto mb-4 rounded-md opacity-80 animate-pulse" />
          <p className="text-sm text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex h-screen bg-background">
        {/* Left column — login */}
        <div className="flex flex-col w-full md:w-1/2 items-center justify-center px-10 relative">
          <div className="absolute top-4 right-4">
            <ThemeToggle />
          </div>
          <div className="w-full max-w-sm text-center">
            <img
              src={headerImg}
              alt="Studio PM"
              className="w-full h-28 mx-auto mb-4 object-cover object-left"
              data-testid="icon-login-logo"
            />
            <p className="text-sm text-muted-foreground mb-4" data-testid="text-login-description">
              Sign in to access your project pipeline.
            </p>
            <Button
              variant="default"
              size="default"
              onClick={() => { window.location.href = "/auth/google"; }}
              className="gap-2 w-full"
              data-testid="button-google-login"
            >
              <SiGoogle className="w-4 h-4" />
              Sign in with Google
            </Button>
          </div>
        </div>

        {/* Right column — architectural image with quote */}
        <div className="hidden md:flex md:w-1/2 relative overflow-hidden">
          <img
            src={archBg}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-black/10" />
          <div className="absolute inset-0 z-10 flex items-center justify-center p-12">
            <p className="text-white text-3xl font-semibold leading-relaxed tracking-widest max-w-sm text-center" style={{textShadow: "0 2px 16px rgba(0,0,0,0.7)"}}>
              The industries leading project pipeline manager. Track every lead, proposal, project, expense, and invoice from one place.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return <WorkspaceProvider><WorkspaceBoundary>{children}</WorkspaceBoundary></WorkspaceProvider>;
}

function AppLayout() {
  const { data: user } = useQuery<User | null>({
    queryKey: ["/auth/user"],
    retry: false,
  });

  const [location] = useLocation();
  const pageTitle = getPageTitle(location);

  const sidebarStyle = {
    "--sidebar-width": "14rem",
    "--sidebar-width-icon": "3.5rem",
  };

  return (
    <SidebarProvider className="h-screen min-h-0 overflow-hidden" style={sidebarStyle as React.CSSProperties}>
      <div className="flex h-full w-full overflow-hidden">
        <AppSidebar user={user} />
        <div className="flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden">
          <header className="h-14 border-b flex items-center justify-between px-4 flex-shrink-0 gap-4 bg-background">
            <div className="flex items-center gap-3">
              <SidebarTrigger data-testid="button-sidebar-toggle" />
              {pageTitle && (
                <span className="text-base font-semibold uppercase tracking-widest" data-testid="text-page-title">
                  {pageTitle}
                </span>
              )}
            </div>
            <ThemeToggle />
          </header>
          <main className="flex-1 min-h-0 overflow-hidden">
            <Switch>
              <Route path="/" component={DashboardPage} />
              <Route path="/projects" component={ProjectsPage} />
              <Route path="/projects/new" component={NewProjectPage} />
              <Route path="/projects/:id" component={ProjectDetailPage} />
              <Route path="/companies" component={CompaniesPage} />
              <Route path="/contacts" component={ContactsPage} />
              <Route path="/doc-builder" component={Home} />
              <Route path="/profile/firm" component={FirmProfilePage} />
              <Route path="/profile/contact" component={ContactProfilePage} />
              <Route path="/settings/team" component={TeamSettingsPage} />
              <Route path="/settings/phases" component={StandardPhasesSettingsPage} />
              <Route path="/invite" component={InvitePage} />
              <Route component={NotFound} />
            </Switch>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

function Router() {
  const [location] = useLocation();
  if (location === "/google-template-picker") return <GoogleTemplatePickerPage />;
  return (
    <AuthGate>
      <AppLayout />
    </AuthGate>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Router />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
