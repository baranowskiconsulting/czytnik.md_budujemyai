// Czytnik MD - wlasne okno czytnika (CzytnikMD.exe).
// Okno WinForms z kontrolka Microsoft Edge WebView2. Strone serwuje czytnik.py (serwer na 127.0.0.1).
// Wlasne okno pozwala ukryc je przed nagrywaniem ekranu (SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE),
// czego nie da sie zrobic z oknem przegladarki Edge. Bez bibliotek WebView2 - stare okno Edge (czytnik.py).
// Kompiluje go narzedzia\windows.ps1 kompilatorem C# z .NET Framework (C# 5). Sciezke do pythonw.exe
// skrypt wstawia w miejsce __PYTHONW__. Plik celowo bez polskich liter (polskie znaki jako \u....).
// Copyright 2026 Daniel Baranowski, BudujemyAI. Licencja Apache 2.0.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Czytnik MD")]
[assembly: AssemblyProduct("Czytnik MD")]
[assembly: AssemblyDescription("Czytnik MD BudujemyAI")]
[assembly: AssemblyCompany("BudujemyAI")]
[assembly: AssemblyCopyright("Copyright 2026 Daniel Baranowski, BudujemyAI")]
[assembly: AssemblyVersion("1.6.1.0")]
[assembly: AssemblyFileVersion("1.6.1.0")]

static class Program
{
    const string Pythonw = @"__PYTHONW__";
    public static string Folder;
    public static string FolderWebView2;

    [DllImport("user32.dll")]
    static extern bool SetProcessDpiAwarenessContext(IntPtr wartosc);

    [STAThread]
    static int Main(string[] args)
    {
        Folder = AppDomain.CurrentDomain.BaseDirectory;
        FolderWebView2 = Path.Combine(Folder, "narzedzia", "webview2");
        string plik = args.Length > 0 ? args[0] : null;

        bool jestWebView2 = File.Exists(Path.Combine(FolderWebView2, "Microsoft.Web.WebView2.WinForms.dll"))
            && File.Exists(Path.Combine(FolderWebView2, "WebView2Loader.dll"))
            && Environment.GetEnvironmentVariable("CZYTNIK_BEZ_WEBVIEW2") == null;
        if (!jestWebView2) return OknoPrzegladarki(plik);

        // biblioteki WebView2 leza w narzedzia\webview2, nie obok exe
        AppDomain.CurrentDomain.AssemblyResolve += delegate (object s, ResolveEventArgs e)
        {
            string nazwa = new AssemblyName(e.Name).Name;
            string p = Path.Combine(FolderWebView2, nazwa + ".dll");
            return File.Exists(p) ? Assembly.LoadFrom(p) : null;
        };

        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (Exception) { } // ostre okno na ekranach z powiekszeniem

        string adres = PobierzAdres(plik);
        if (adres == null) return 1;
        try
        {
            return OknoCzytnika.Uruchom(adres);
        }
        catch (Exception e)
        {
            Dziennik("Okno WebView2 nie ruszylo: " + e);
            return OknoPrzegladarki(plik);
        }
    }

    public static string PythonExe()
    {
        string p = Path.Combine(Path.GetDirectoryName(Pythonw), "python.exe");
        return File.Exists(p) ? p : Pythonw;
    }

    static string Cytuj(string s) { return "\"" + s + "\""; }

    // czytnik.py --adres: folder notatek (pierwsze uruchomienie), serwer w tle, adres strony
    public static string PobierzAdres(string plik)
    {
        string argumenty = Cytuj(Path.Combine(Folder, "czytnik.py")) + " --adres";
        if (plik != null) argumenty += " " + Cytuj(plik);
        ProcessStartInfo psi = new ProcessStartInfo(PythonExe(), argumenty);
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.RedirectStandardOutput = true;
        psi.StandardOutputEncoding = Encoding.UTF8;
        psi.WorkingDirectory = Folder;
        psi.EnvironmentVariables["PYTHONIOENCODING"] = "utf-8";
        try
        {
            using (Process p = Process.Start(psi))
            {
                string wynik = p.StandardOutput.ReadToEnd();
                p.WaitForExit();
                foreach (string linia in wynik.Split('\n'))
                {
                    string l = linia.Trim();
                    if (l.StartsWith("http://127.0.0.1:")) return l;
                }
            }
        }
        catch (Exception e)
        {
            Blad("Nie udało się uruchomić Pythona:\n" + PythonExe() + "\n\n" + e.Message +
                 "\n\nUruchom ponownie Zainstaluj.cmd w folderze czytnika.");
        }
        return null;
    }

    // awaryjnie: dotychczasowe okno Edge/Chrome w trybie aplikacji (bez ukrywania przed nagrywaniem)
    public static int OknoPrzegladarki(string plik)
    {
        string argumenty = Cytuj(Path.Combine(Folder, "czytnik.py"));
        if (plik != null) argumenty += " " + Cytuj(plik);
        try
        {
            ProcessStartInfo psi = new ProcessStartInfo(Pythonw, argumenty);
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WorkingDirectory = Folder;
            Process.Start(psi);
            return 0;
        }
        catch (Exception e)
        {
            Blad("Nie udało się uruchomić Pythona:\n" + Pythonw + "\n\n" + e.Message +
                 "\n\nUruchom ponownie Zainstaluj.cmd w folderze czytnika.");
            return 1;
        }
    }

    public static void Blad(string tekst)
    {
        MessageBox.Show(tekst, "Czytnik MD", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }

    public static void Dziennik(string tekst)
    {
        try { File.AppendAllText(Path.Combine(Folder, "okno.log"), DateTime.Now.ToString("s") + " " + tekst + Environment.NewLine); }
        catch (Exception) { }
    }
}

class OknoCzytnika : Form
{
    [DllImport("user32.dll", SetLastError = true)]
    static extern bool SetWindowDisplayAffinity(IntPtr hWnd, uint affinity);

    const uint WDA_NONE = 0x0;
    const uint WDA_MONITOR = 0x1;
    const uint WDA_EXCLUDEFROMCAPTURE = 0x11;

    readonly string adres;
    readonly string plikUstawien;
    readonly Dictionary<string, string> ustawienia = new Dictionary<string, string>();
    readonly WebView2 web;
    bool ukryte;
    string stanUkrycia = "wylaczone";

    public static int Uruchom(string adres)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new OknoCzytnika(adres));
        return 0;
    }

    OknoCzytnika(string adres)
    {
        this.adres = adres;
        plikUstawien = Path.Combine(Program.Folder, "okno.ini");
        WczytajUstawienia();
        UtworzIkoneRaz();

        Text = "Czytnik MD";
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { }
        BackColor = Color.FromArgb(31, 31, 30);
        MinimumSize = new Size(480, 360);
        UstawPolozenie();

        web = new WebView2();
        web.Dock = DockStyle.Fill;
        web.DefaultBackgroundColor = Color.FromArgb(31, 31, 30);
        Controls.Add(web);

        ukryte = Ustawienie("ukryte", "0") == "1";
        Load += async delegate
        {
            try
            {
                CoreWebView2Environment.SetLoaderDllFolderPath(Program.FolderWebView2);
                CoreWebView2Environment srodowisko = await CoreWebView2Environment.CreateAsync(
                    null, Path.Combine(Program.Folder, ".profil-webview"), null);
                await web.EnsureCoreWebView2Async(srodowisko);
                Przygotuj();
                web.CoreWebView2.Navigate(adres);
            }
            catch (Exception e)
            {
                Program.Dziennik("WebView2: " + e);
                Hide();
                Program.OknoPrzegladarki(null);
                Close();
            }
        };
        FormClosing += delegate { ZapiszUstawienia(); };
    }

    // ukrycie zakladamy, zanim okno pierwszy raz pojawi sie na ekranie
    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        if (ukryte) Ukryj(true);
    }

    void Przygotuj()
    {
        CoreWebView2Settings s = web.CoreWebView2.Settings;
        s.AreDevToolsEnabled = false;
        s.IsStatusBarEnabled = false;
        s.IsZoomControlEnabled = true;

        web.CoreWebView2.DocumentTitleChanged += delegate { Text = web.CoreWebView2.DocumentTitle; };

        // linki do internetu otwieramy w domyslnej przegladarce, nie w oknie czytnika
        web.CoreWebView2.NewWindowRequested += delegate (object o, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            OtworzNaZewnatrz(e.Uri);
        };
        web.CoreWebView2.NavigationStarting += delegate (object o, CoreWebView2NavigationStartingEventArgs e)
        {
            if (!e.Uri.StartsWith(Poczatek(adres)))
            {
                e.Cancel = true;
                OtworzNaZewnatrz(e.Uri);
            }
        };

        // wiadomosci ze strony: "ukryj:1", "ukryj:0", "stan", "serwer", "pdf:<folder>|<nazwa.pdf>"
        web.CoreWebView2.WebMessageReceived += delegate (object o, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string w;
            try { w = e.TryGetWebMessageAsString(); } catch (Exception) { return; }
            if (w.StartsWith("pdf:")) { ZapiszPdf(w.Substring(4)); return; }
            if (w == "serwer") { WznowSerwer(null); return; }
            if (w == "ukryj:1") Ukryj(true);
            else if (w == "ukryj:0") Ukryj(false);
            WyslijStan();
        };
        web.CoreWebView2.NavigationCompleted += delegate (object o, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (e.IsSuccess) { probyStrony = 0; WyslijStan(); return; }
            // serwer zniknal, zanim strona zdazyla sie wczytac: uruchom go i sprobuj jeszcze raz
            if (e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled || probyStrony >= 3) return;
            probyStrony++;
            Program.Dziennik("Strona sie nie wczytala (" + e.WebErrorStatus + "), proba " + probyStrony);
            WznowSerwer(delegate { web.CoreWebView2.Navigate(adres); });
        };
    }

    // Serwer w tle moze zniknac przy otwartym oknie. Strona prosi wtedy wiadomoscia "serwer", a okno
    // uruchamia go tak samo jak przy starcie (czytnik.py --adres nic nie zmienia, gdy serwer dziala).
    bool wznawianie;
    int probyStrony;
    void WznowSerwer(Action potem)
    {
        if (wznawianie) return;
        wznawianie = true;
        Program.Dziennik("Wznawiam serwer w tle");
        Task.Run(delegate { Program.PobierzAdres(null); }).ContinueWith(delegate
        {
            wznawianie = false;
            if (potem != null && !IsDisposed) potem();
        }, TaskScheduler.FromCurrentSynchronizationContext());
    }

    static string Poczatek(string url)
    {
        Uri u = new Uri(url);
        return u.Scheme + "://" + u.Authority + "/";
    }

    static void OtworzNaZewnatrz(string uri)
    {
        if (uri == null) return;
        if (!(uri.StartsWith("http://") || uri.StartsWith("https://") || uri.StartsWith("mailto:"))) return;
        try { Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true }); } catch (Exception) { }
    }

    void Ukryj(bool wlacz)
    {
        if (!IsHandleCreated) { ukryte = wlacz; return; }
        if (!wlacz)
        {
            SetWindowDisplayAffinity(Handle, WDA_NONE);
            ukryte = false;
            stanUkrycia = "wylaczone";
        }
        else if (SetWindowDisplayAffinity(Handle, WDA_EXCLUDEFROMCAPTURE))
        {
            ukryte = true;
            stanUkrycia = "ukryte";
        }
        else if (SetWindowDisplayAffinity(Handle, WDA_MONITOR))
        {
            ukryte = true;
            stanUkrycia = "czarne"; // Windows starszy niz 10 (2004): okno w nagraniu jest czarne
        }
        else
        {
            ukryte = false;
            stanUkrycia = "blad";
        }
        ustawienia["ukryte"] = ukryte ? "1" : "0";
        ZapiszUstawienia();
    }

    // "Zapisz jako PDF": systemowe okno zapisu, potem PDF z WebView2 (style @media print strony,
    // z tlem motywu, bez naglowkow i stopek przegladarki, A4). CZYTNIK_PDF_TEST=<plik> pomija okno (testy).
    void ZapiszPdf(string dane)
    {
        int i = dane.LastIndexOf('|');
        string folder = i >= 0 ? dane.Substring(0, i) : "";
        string nazwa = i >= 0 ? dane.Substring(i + 1) : dane;
        foreach (char c in Path.GetInvalidFileNameChars()) nazwa = nazwa.Replace(c, ' ');
        string cel = Environment.GetEnvironmentVariable("CZYTNIK_PDF_TEST");
        if (string.IsNullOrEmpty(cel))
        {
            using (SaveFileDialog d = new SaveFileDialog())
            {
                d.Title = "Czytnik MD — zapisz jako PDF";
                d.Filter = "PDF (*.pdf)|*.pdf";
                d.FileName = nazwa;
                d.OverwritePrompt = true;
                if (folder.Length > 0 && Directory.Exists(folder)) d.InitialDirectory = folder;
                if (d.ShowDialog(this) != DialogResult.OK) { Wyslij("pdf:anulowano"); return; }
                cel = d.FileName;
            }
        }
        try
        {
            CoreWebView2PrintSettings ust = web.CoreWebView2.Environment.CreatePrintSettings();
            ust.ShouldPrintBackgrounds = true;
            ust.ShouldPrintHeaderAndFooter = false;
            // prawie A4 (209,6 x 296,9 mm), ale w pelnych pikselach CSS (792 x 1122): przy dokladnym A4 Chromium
            // zostawia na prawej krawedzi marginesow pasek bez tla
            ust.PageWidth = 8.25;
            ust.PageHeight = 11.6875;
            ust.MarginTop = 0; ust.MarginBottom = 0; ust.MarginLeft = 0; ust.MarginRight = 0; // marginesy daje @page w CSS
            string plik = cel;
            web.CoreWebView2.PrintToPdfAsync(plik, ust).ContinueWith(delegate (Task<bool> t)
            {
                if (!t.IsFaulted && t.Result) Wyslij("pdf:ok:" + plik);
                else
                {
                    Program.Dziennik("PDF: " + (t.IsFaulted ? t.Exception.GetBaseException().ToString() : "PrintToPdfAsync = false"));
                    Wyslij("pdf:blad:" + (t.IsFaulted ? t.Exception.GetBaseException().Message : "WebView2 nie zapisał pliku"));
                }
            }, TaskScheduler.FromCurrentSynchronizationContext());
        }
        catch (Exception e)
        {
            Program.Dziennik("PDF: " + e);
            Wyslij("pdf:blad:" + e.Message);
        }
    }

    void Wyslij(string wiadomosc)
    {
        try { if (web.CoreWebView2 != null) web.CoreWebView2.PostWebMessageAsString(wiadomosc); }
        catch (Exception) { }
    }

    void WyslijStan()
    {
        try { if (web.CoreWebView2 != null) web.CoreWebView2.PostWebMessageAsString("ukrycie:" + stanUkrycia); }
        catch (Exception) { }
    }

    // ---------------------------------------------------------------- ustawienia okna (okno.ini)
    string Ustawienie(string klucz, string domyslnie)
    {
        string w;
        return ustawienia.TryGetValue(klucz, out w) ? w : domyslnie;
    }

    // Ikona "Czytnik MD" na pulpicie przy pierwszym uruchomieniu, gdyby instalator jej nie zostawil
    // (np. uruchomiony na innym koncie). Tylko raz: znacznik ikona=1 w okno.ini, wiec ikony usunietej
    // pozniej przez uzytkownika nie dodajemy na sile.
    void UtworzIkoneRaz()
    {
        if (Ustawienie("ikona", "0") == "1") return;
        try
        {
            string pulpit = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            string lnk = Path.Combine(pulpit, "Czytnik MD.lnk");
            if (!File.Exists(lnk))
            {
                Type typ = Type.GetTypeFromProgID("WScript.Shell");
                object sh = Activator.CreateInstance(typ);
                object s = typ.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, sh, new object[] { lnk });
                Type ts = s.GetType();
                string ico = Path.Combine(Program.Folder, "ikona.ico");
                ts.InvokeMember("TargetPath", BindingFlags.SetProperty, null, s, new object[] { Application.ExecutablePath });
                ts.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, s, new object[] { Program.Folder });
                ts.InvokeMember("IconLocation", BindingFlags.SetProperty, null, s, new object[] { (File.Exists(ico) ? ico : Application.ExecutablePath) + ",0" });
                ts.InvokeMember("Description", BindingFlags.SetProperty, null, s, new object[] { "Czytnik MD - czytelny podglad plikow Markdown" });
                ts.InvokeMember("Save", BindingFlags.InvokeMethod, null, s, null);
                Program.Dziennik("Ikona na pulpicie: " + lnk);
            }
            ustawienia["ikona"] = "1";
            ZapiszUstawienia();
        }
        catch (Exception e) { Program.Dziennik("Ikona na pulpicie: " + e.Message); }
    }

    void WczytajUstawienia()
    {
        try
        {
            foreach (string linia in File.ReadAllLines(plikUstawien))
            {
                int i = linia.IndexOf('=');
                if (i > 0) ustawienia[linia.Substring(0, i).Trim()] = linia.Substring(i + 1).Trim();
            }
        }
        catch (Exception) { }
    }

    void ZapiszUstawienia()
    {
        if (IsHandleCreated && WindowState != FormWindowState.Minimized)
        {
            Rectangle r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            ustawienia["x"] = r.X.ToString();
            ustawienia["y"] = r.Y.ToString();
            ustawienia["szer"] = r.Width.ToString();
            ustawienia["wys"] = r.Height.ToString();
            ustawienia["max"] = WindowState == FormWindowState.Maximized ? "1" : "0";
        }
        StringBuilder sb = new StringBuilder();
        foreach (KeyValuePair<string, string> kv in ustawienia) sb.AppendLine(kv.Key + "=" + kv.Value);
        try { File.WriteAllText(plikUstawien, sb.ToString()); } catch (Exception) { }
    }

    void UstawPolozenie()
    {
        int x, y, w, h;
        if (int.TryParse(Ustawienie("x", ""), out x) && int.TryParse(Ustawienie("y", ""), out y) &&
            int.TryParse(Ustawienie("szer", ""), out w) && int.TryParse(Ustawienie("wys", ""), out h))
        {
            Rectangle r = new Rectangle(x, y, w, h);
            foreach (Screen ekran in Screen.AllScreens)
            {
                if (ekran.WorkingArea.IntersectsWith(r))
                {
                    StartPosition = FormStartPosition.Manual;
                    Bounds = r;
                    if (Ustawienie("max", "0") == "1") WindowState = FormWindowState.Maximized;
                    return;
                }
            }
        }
        Rectangle obszar = Screen.PrimaryScreen.WorkingArea;
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(Math.Min(1500, obszar.Width - 80), Math.Min(950, obszar.Height - 60));
    }
}
