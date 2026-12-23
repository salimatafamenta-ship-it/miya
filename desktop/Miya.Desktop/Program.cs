using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace Miya.Desktop;

internal static class Program
{
    internal static string? InstallateurEnAttente { get; set; }
    /// <summary>Le robot tournait avant une mise à jour lancée depuis Miya : l'installateur rouvre Miya et le relance.</summary>
    internal static bool RelancerRobotApresMiseAJour { get; set; }
    internal static readonly string Racine = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Miya");
    internal static readonly Uri Site = new((Meta("MiyaOrigin") ?? throw new InvalidOperationException()).TrimEnd('/') + "/");
    internal static string? Meta(string nom) => Assembly.GetExecutingAssembly().GetCustomAttributes<AssemblyMetadataAttribute>()
        .FirstOrDefault(a => a.Key == nom)?.Value;

    internal static bool MemeOrigine(Uri url) => url.Scheme == "https" && url.UserInfo.Length == 0 &&
        string.Equals(url.GetLeftPart(UriPartial.Authority), Site.GetLeftPart(UriPartial.Authority), StringComparison.OrdinalIgnoreCase);

    [DllImport("user32.dll")] private static extern bool AllowSetForegroundWindow(int processId);
    private const int ToutProcessus = -1; // ASFW_ANY

    [STAThread]
    static void Main(string[] arguments)
    {
        ApplicationConfiguration.Initialize();
        var nom = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Racine.ToUpperInvariant())));
        using var mutex = new Mutex(true, @"Local\Miya.Desktop." + nom, out var premier);
        var signalAfficher = @"Local\Miya.Desktop.Afficher." + nom;
        if (!premier)
        {
            // Miya est déjà ouverte : sa fenêtre revient au premier plan (une ancienne version ouverte garde le message)
            if (EventWaitHandle.TryOpenExisting(signalAfficher, out var ouverte))
            {
                using (ouverte)
                {
                    AllowSetForegroundWindow(ToutProcessus);
                    ouverte.Set();
                }
            }
            else MessageBox.Show("Miya est déjà ouverte. Retrouvez-la près de l’horloge.", "Miya", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        using var afficher = new EventWaitHandle(false, EventResetMode.AutoReset, signalAfficher);
        // Signal de l'installateur (desktop/installer/Miya.iss) : Miya se ferme le temps de la mise à jour
        using var fermer = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\Miya.Desktop.MiseAJour");
        var capture = arguments is ["--recette-capture", var dossier] ? Path.GetFullPath(dossier) : null;
        var relancerRobot = arguments.Contains("--relancer-robot");
        try
        {
            using (var protectionInstallation = new Mutex(false, "Miya.Desktop.EnCours")) { Application.Run(new Fenetre(capture, afficher, fermer, relancerRobot)); }
        }
        finally { mutex.ReleaseMutex(); }
        if (InstallateurEnAttente is { } fichier)
        {
            var lancement = new ProcessStartInfo(fichier) { UseShellExecute = true };
            if (RelancerRobotApresMiseAJour) lancement.Arguments = "/relancer-robot=1";
            try { Process.Start(lancement)?.Dispose(); }
            catch (System.ComponentModel.Win32Exception)
            {
                MessageBox.Show("Impossible d’ouvrir l’installateur. Relancez Miya Desktop pour réessayer.", "Miya Desktop");
            }
        }
    }
}
