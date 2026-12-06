using System.Diagnostics;
using System.Drawing;
using System.Security.Cryptography;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Miya.Desktop;

internal sealed class Fenetre : Form
{
    private readonly Robot robot = new();
    private readonly WebView2 web = new() { Dock = DockStyle.Fill };
    private readonly Label resume = new() { AutoSize = true, Padding = new(12, 8, 12, 8) };
    private readonly Label detail = new() { AutoSize = true, Padding = new(4), MaximumSize = new(750, 0) };
    private readonly TextBox nom = new() { Width = 260, MaxLength = 60, Text = Environment.MachineName };
    private readonly TextBox code = new() { Width = 120, MaxLength = 9, CharacterCasing = CharacterCasing.Upper };
    private readonly ToolStripEtat barre;
    private readonly NotifyIcon zone = new() { Icon = SystemIcons.Application, Text = "Miya Desktop", Visible = true };
    private readonly System.Windows.Forms.Timer horloge = new() { Interval = 1_000 };
    private Poste? poste = Jumelage.Charger();
    private bool sortie, action, paire, essaieApresConnexion;
    private Uri? approbation;
    private FormWindowState avantPleinEcran;
    private bool pleinEcran;
    private TabControl onglets = new() { Dock = DockStyle.Fill };
    private VersionPubliee? versionDisponible;
    private bool etaitConnecte;

    internal Fenetre()
    {
        Text = "Miya Desktop";
        Icon = SystemIcons.Application;
        Width = 1200; Height = 820;
        MinimumSize = new(480, 400);
        StartPosition = FormStartPosition.CenterScreen;
        barre = new ToolStripEtat(resume);
        Controls.Add(onglets);
        Controls.Add(barre);
        var application = new TabPage("Miya");
        application.Controls.Add(web);
        onglets.TabPages.Add(application);
        var local = new TabPage("Robot du magasin") { AutoScroll = true };
        onglets.TabPages.Add(local);
        local.Controls.Add(Panneau());
        if (poste?.Nom is { Length: >0 } ancienNom) nom.Text = ancienNom;
        var menu = new ContextMenuStrip();
        menu.Items.Add("Ouvrir Miya", null, (_, _) => Afficher(false));
        menu.Items.Add("Robot du magasin", null, (_, _) => Afficher(true));
        menu.Items.Add("Mettre en pause", null, async (_, _) => await Executer(() => Commander("pause")));
        menu.Items.Add("Reprendre", null, async (_, _) => await Executer(() => Commander("resume")));
        menu.Items.Add("Redémarrer le robot", null, async (_, _) => await Executer(Redemarrer));
        menu.Items.Add("Quitter Miya", null, async (_, _) => await Executer(Quitter));
        zone.ContextMenuStrip = menu;
        zone.DoubleClick += (_, _) => Afficher(false);
        horloge.Tick += (_, _) => Rafraichir();
        horloge.Start();
        Shown += async (_, _) => {
            await Executer(InitialiserWeb);
            _ = ChercherMiseAJourSilencieuse();
        };
        FormClosing += (s, e) => {
            if (sortie || e.CloseReason == CloseReason.WindowsShutDown || e.CloseReason == CloseReason.TaskManagerClosing) return;
            e.Cancel = true;
            Hide();
        };
        FormClosed += (_, _) => { zone.Dispose(); horloge.Dispose(); };
    }

    private Control Panneau()
    {
        var boite = new FlowLayoutPanel { Dock = DockStyle.Fill, AutoScroll = true, FlowDirection = FlowDirection.TopDown, WrapContents = false, Padding = new(16) };
        boite.Controls.Add(detail);
        boite.Controls.Add(Ligne(new Label { Text = "Nom de cet ordinateur", AutoSize = true }, nom,
            Bouton("Renommer", Renommer)));
        boite.Controls.Add(Ligne(Bouton("Connecter ce poste", Connecter),
            Bouton("Migrer le robot installé", Migrer), Bouton("Déconnecter ce poste", Deconnecter)));
        boite.Controls.Add(Ligne(new Label { Text = "Code de secours", AutoSize = true }, code,
            Bouton("Utiliser le code", Recuperer)));
        boite.Controls.Add(Ligne(Bouton("Démarrer", Demarrer), Bouton("Mettre en pause", () => Commander("pause")),
            Bouton("Reprendre", () => Commander("resume")), Bouton("Arrêter", () => Commander("stop")), Bouton("Redémarrer", Redemarrer)));
        boite.Controls.Add(Ligne(Bouton("Tester la connexion", Tester), Bouton("Vérifier les mises à jour", MettreAJour),
            Bouton("Quitter Miya", Quitter)));
        var fenetre = new Button { Text = "Plein écran / revenir à la fenêtre", AutoSize = true };
        fenetre.Click += (_, _) => {
            if (!pleinEcran) { avantPleinEcran = WindowState; FormBorderStyle = FormBorderStyle.None; WindowState = FormWindowState.Maximized; }
            else { FormBorderStyle = FormBorderStyle.Sizable; WindowState = avantPleinEcran; }
            pleinEcran = !pleinEcran;
        };
        boite.Controls.Add(fenetre);
        boite.Controls.Add(new Label {
            AutoSize = true, MaximumSize = new(650, 0),
            Text = "Fermer la fenêtre laisse le robot fonctionner près de l’horloge. Les commandes d’arrêt et de redémarrage attendent la fin de la mission en cours.",
        });
        return boite;
    }

    private static Control Ligne(params Control[] controles)
    {
        var ligne = new FlowLayoutPanel { AutoSize = true, WrapContents = true, MaximumSize = new(740, 0), Margin = new(0, 3, 0, 3) };
        ligne.Controls.AddRange(controles); return ligne;
    }
    private Button Bouton(string titre, Func<Task> commande)
    {
        var b = new Button { Text = titre, AutoSize = true };
        b.Click += async (_, _) => await Executer(commande);
        return b;
    }

    private async Task Executer(Func<Task> commande)
    {
        if (action) return;
        action = true;
        try { await commande(); }
        catch (OperationCanceledException) { Alerter("Miya n’a pas reçu de confirmation à temps. Vérifiez l’état avant de réessayer."); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException or HttpRequestException
            or CryptographicException or System.Management.ManagementException or System.ComponentModel.Win32Exception or WebView2RuntimeNotFoundException
            or System.Text.Json.JsonException or FormatException or ArgumentException)
        {
            Alerter(e is InvalidOperationException ? e.Message : "L’opération n’a pas abouti. Vérifiez votre connexion, les droits du poste et l’installation de Miya.");
        }
        finally { action = false; if (!IsDisposed) Rafraichir(); }
    }

    private static void Alerter(string message) => MessageBox.Show(message, "Miya Desktop", MessageBoxButtons.OK, MessageBoxIcon.Information);
    private static bool Confirmer(string message) => MessageBox.Show(message, "Miya Desktop", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) == DialogResult.OK;
    private void Afficher(bool local) { Show(); WindowState = FormWindowState.Normal; Activate(); onglets.SelectedIndex = local ? 1 : 0; }

    private async Task InitialiserWeb()
    {
        if (Program.Site.Scheme != "https" || Program.Site.AbsolutePath != "/" || Program.Site.Query.Length > 0
            || Program.Site.UserInfo.Length > 0 || Program.Site.Fragment.Length > 0) throw new InvalidOperationException("Origine Miya invalide.");
        var profil = Path.Combine(Program.Racine, "Desktop", "WebView2");
        var environnement = await CoreWebView2Environment.CreateAsync(userDataFolder: profil);
        await web.EnsureCoreWebView2Async(environnement);
        var coeur = web.CoreWebView2;
        coeur.Settings.AreDevToolsEnabled = false;
        coeur.Settings.AreHostObjectsAllowed = false;
        coeur.Settings.IsWebMessageEnabled = false;
        coeur.Settings.AreDefaultScriptDialogsEnabled = false;
        coeur.NavigationStarting += (_, e) => e.Cancel = !Uri.TryCreate(e.Uri, UriKind.Absolute, out var destination) || !Program.MemeOrigine(destination);
        coeur.FrameNavigationStarting += (_, e) => e.Cancel = !Uri.TryCreate(e.Uri, UriKind.Absolute, out var destination) || !Program.MemeOrigine(destination);
        coeur.NewWindowRequested += (_, e) => {
            e.Handled = true;
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var destination) && Program.MemeOrigine(destination))
                coeur.Navigate(destination.AbsoluteUri);
        };
        coeur.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
        coeur.NavigationCompleted += (_, _) => {
            if (!paire || approbation is null || web.Source is not { } uri) return;
            if (uri.AbsolutePath == "/login") essaieApresConnexion = true;
            else if (essaieApresConnexion && uri.AbsolutePath.StartsWith("/espace", StringComparison.Ordinal) && uri.AbsolutePath != approbation.AbsolutePath)
            {
                essaieApresConnexion = false;
                coeur.Navigate(approbation.AbsoluteUri);
            }
        };
        coeur.Navigate(new Uri(Program.Site, "espace").AbsoluteUri);
    }

    private string NomSaisi()
    {
        var valeur = nom.Text.Trim();
        return valeur.Length > 0 ? valeur : throw new InvalidOperationException("Indiquez le nom de cet ordinateur.");
    }

    private async Task Connecter()
    {
        if (poste is not null) throw new InvalidOperationException("Ce poste est déjà connecté. Vous pouvez d’abord le déconnecter.");
        if (web.CoreWebView2 is null) throw new InvalidOperationException("Le navigateur intégré n’est pas encore prêt.");
        var verifier = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        approbation = Jumelage.Approbation(verifier, NomSaisi());
        paire = true;
        essaieApresConnexion = false;
        var preuve = approbation.Query.Split('&')[0].Split('=')[1][..8].ToUpperInvariant();
        Afficher(false);
        Alerter("Dans Miya, connectez-vous au bon magasin et vérifiez le repère " + preuve + " avant d’autoriser cet ordinateur.");
        web.CoreWebView2.Navigate(approbation.AbsoluteUri);
        using var delai = new CancellationTokenSource(TimeSpan.FromMinutes(5));
        try
        {
            while (poste is null)
            {
                await Task.Delay(TimeSpan.FromSeconds(3), delai.Token);
                poste = await Jumelage.ReprendreAsync(verifier, delai.Token);
            }
            Jumelage.Sauvegarder(poste);
            Afficher(true);
        }
        finally { paire = false; approbation = null; }
    }

    private async Task Recuperer()
    {
        if (poste is not null) throw new InvalidOperationException("Ce poste est déjà connecté.");
        poste = await Jumelage.RecupererAsync(code.Text, NomSaisi());
        code.Clear();
        Jumelage.Sauvegarder(poste);
    }

    private Task Migrer()
    {
        var ancien = Jumelage.ChargerAncien();
        if (ancien is null && poste is null) throw new InvalidOperationException("Aucun jumelage historique compatible n’a été trouvé.");
        if (!Confirmer("Le raccourci de démarrage de l’ancien robot sera désactivé. Le profil Chrome et la configuration existante sont conservés.")) return Task.CompletedTask;
        Robot.DesactiverAncienLanceur();
        poste ??= ancien;
        Jumelage.Sauvegarder(poste!);
        return Task.CompletedTask;
    }

    private async Task Tester()
    {
        if (poste is null) throw new InvalidOperationException("Connectez ce poste à votre magasin.");
        poste = await Jumelage.EtatAsync(poste);
        Jumelage.Sauvegarder(poste);
        nom.Text = poste.Nom ?? nom.Text;
        Alerter("Connexion au magasin confirmée.");
    }

    private async Task Renommer()
    {
        if (poste is null) throw new InvalidOperationException("Connectez ce poste à votre magasin.");
        poste = await Jumelage.EtatAsync(poste, NomSaisi());
        Jumelage.Sauvegarder(poste);
    }

    private async Task Deconnecter()
    {
        if (poste is null || !Confirmer("Révoquer uniquement cet ordinateur ? Le robot s’arrêtera d’abord sans interrompre une mission.")) return;
        await Commander("stop", confirmer: false);
        await Jumelage.EtatAsync(poste, revoquer: true);
        Jumelage.Effacer();
        poste = null;
    }

    private Task Demarrer()
    {
        if (!robot.RepriseAControler || Confirmer("Le robot s’est arrêté pendant une mission. Vérifiez l’état de cette mission dans Miya avant de relancer le poste."))
            robot.Demarrer(poste);
        return Task.CompletedTask;
    }

    private async Task Commander(string commande, bool confirmer = true)
    {
        if (!robot.Actif) return;
        if (confirmer && robot.Lire()?.Etat == "occupe" &&
            !Confirmer("Une mission est en cours. Miya appliquera votre demande après cette mission.")) return;
        using var delai = new CancellationTokenSource(robot.Lire()?.Etat == "occupe" ? TimeSpan.FromMinutes(30) : TimeSpan.FromSeconds(75));
        await robot.CommanderAsync(commande, delai.Token);
    }

    private async Task Redemarrer()
    {
        await Commander("stop");
        if (!robot.Actif) await Demarrer();
    }

    private async Task Quitter()
    {
        await Commander("stop");
        if (robot.Actif) return;
        sortie = true;
        Close();
    }

    private async Task ChercherMiseAJourSilencieuse()
    {
        if (!MisesAJour.Configurees) return;
        try { versionDisponible = await MisesAJour.Verifier(); }
        catch { /* Une vérification silencieuse ne bloque pas la connexion. */ }
    }

    private async Task MettreAJour()
    {
        var disponible = await MisesAJour.Verifier();
        versionDisponible = disponible;
        if (disponible is null) { Alerter("Cette installation est à jour."); return; }
        if (!Confirmer("Installer Miya Desktop " + disponible.Version + " après l’arrêt normal du robot ?")) return;
        var fichier = await MisesAJour.Telecharger(disponible);
        await Commander("stop", confirmer: false);
        if (robot.Actif) return;
        Process.Start(new ProcessStartInfo(fichier) { UseShellExecute = true })?.Dispose();
        sortie = true;
        Close();
    }

    private void Rafraichir()
    {
        var etat = robot.Lire();
        var signal = etat is { } && etat.VuLe > DateTimeOffset.UtcNow.AddSeconds(-20);
        var actif = robot.Actif;
        var connecte = actif && signal && etat is { Connecte: true };
        var statut = !actif ? robot.RepriseAControler ? "Arrêt en cours de mission · vérification nécessaire" : "Robot arrêté"
            : !signal ? "Robot sans signal récent" : etat?.Etat switch {
                "occupe" => "Mission en cours", "pause" => "Robot en pause", "arret" => "Robot s’arrête", _ => "Robot disponible",
            };
        resume.Text = poste is null ? "Poste non jumelé" : statut + (connecte ? " · connecté" : " · hors connexion");
        detail.Text = $"{resume.Text}\nMagasin : {poste?.Magasin ?? "non renseigné"}\nPoste : {poste?.Nom ?? Environment.MachineName}\n"
            + $"Version du robot : {etat?.Version ?? "non démarré"} · Miya Desktop {MisesAJour.Locale}\n"
            + $"Dernier signal local : {etat?.VuLe.ToLocalTime().ToString("g") ?? "aucun"}\nNavigateur d’exécution : Google Chrome\n"
            + (etat?.Mission is { Length:>0 } id ? "Mission : " + id + "\n" : "")
            + (versionDisponible is { } v ? "Mise à jour signée disponible : " + v.Version : "");
        if (etaitConnecte && !connecte && actif) zone.ShowBalloonTip(3_000, "Miya", "Le robot a perdu sa connexion. L’état reste consultable dans Miya Desktop.", ToolTipIcon.Warning);
        etaitConnecte = connecte;
    }

    private sealed class ToolStripEtat : Panel
    {
        internal ToolStripEtat(Label message)
        {
            Dock = DockStyle.Bottom;
            AutoSize = true;
            Controls.Add(message);
        }
    }
}
