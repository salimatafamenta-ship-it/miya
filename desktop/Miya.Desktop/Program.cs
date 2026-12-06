using System.Reflection;
using System.Security.Cryptography;
using System.Text;

namespace Miya.Desktop;

internal static class Program
{
    internal static readonly string Racine = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Miya");
    internal static readonly Uri Site = new((Meta("MiyaOrigin") ?? throw new InvalidOperationException()).TrimEnd('/') + "/");
    internal static string? Meta(string nom) => Assembly.GetExecutingAssembly().GetCustomAttributes<AssemblyMetadataAttribute>()
        .FirstOrDefault(a => a.Key == nom)?.Value;

    internal static bool MemeOrigine(Uri url) => url.Scheme == "https" && url.UserInfo.Length == 0 &&
        string.Equals(url.GetLeftPart(UriPartial.Authority), Site.GetLeftPart(UriPartial.Authority), StringComparison.OrdinalIgnoreCase);

    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        var nom = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Racine.ToUpperInvariant())));
        using var mutex = new Mutex(true, @"Local\Miya.Desktop." + nom, out var premier);
        if (!premier)
        {
            MessageBox.Show("Miya est déjà ouverte. Retrouvez-la près de l’horloge.", "Miya", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        try { Application.Run(new Fenetre()); }
        finally { mutex.ReleaseMutex(); }
    }
}
