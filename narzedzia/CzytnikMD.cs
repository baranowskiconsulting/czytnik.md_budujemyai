// Czytnik MD - maly program uruchamiajacy (CzytnikMD.exe).
// Dzieki niemu czytnik widnieje w "Otworz za pomoca" i moze byc domyslnym programem dla plikow .md.
// Kompiluje go narzedzia\windows.ps1 kompilatorem C# z .NET Framework (jest w kazdym Windows 10/11).
// Sciezke do pythonw.exe wstawia skrypt w miejsce __PYTHONW__.
// Copyright 2026 Daniel Baranowski, BudujemyAI. Licencja Apache 2.0.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("Czytnik MD")]
[assembly: AssemblyProduct("Czytnik MD")]
[assembly: AssemblyDescription("Czytnik MD BudujemyAI")]
[assembly: AssemblyCompany("BudujemyAI")]
[assembly: AssemblyCopyright("Copyright 2026 Daniel Baranowski, BudujemyAI")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

static class Program
{
    const string Pythonw = @"__PYTHONW__";

    [STAThread]
    static int Main(string[] args)
    {
        string folder = AppDomain.CurrentDomain.BaseDirectory;
        string skrypt = Path.Combine(folder, "czytnik.py");
        string argumenty = "\"" + skrypt + "\"";
        if (args.Length > 0) argumenty += " \"" + args[0] + "\"";
        try
        {
            ProcessStartInfo psi = new ProcessStartInfo(Pythonw, argumenty);
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WorkingDirectory = folder;
            Process.Start(psi);
            return 0;
        }
        catch (Exception e)
        {
            MessageBox.Show(
                "Nie udało się uruchomić Pythona:\n" + Pythonw + "\n\n" + e.Message +
                "\n\nUruchom ponownie Zainstaluj.cmd w folderze czytnika.",
                "Czytnik MD", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
