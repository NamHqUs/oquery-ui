namespace OQuery.Database.Scripts;

/// <summary>
/// Receives step messages (script started, finished, failed) while a database's scripts run.
/// The caller sets <see cref="Current"/> around a run and clears it afterwards; with no receiver, nothing is reported.
/// </summary>
public static class ScriptProgress
{
    private static readonly AsyncLocal<Action<string>?> Sink = new();

    public static Action<string>? Current
    {
        get => Sink.Value;
        set => Sink.Value = value;
    }
}
