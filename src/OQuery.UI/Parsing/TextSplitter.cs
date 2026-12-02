namespace OQuery.UI.Parsing;

internal static class TextSplitter
{
    /// <summary>Splits on the delimiters that sit outside parentheses, brackets, and angle-bracket constants.</summary>
    public static List<string> SplitTopLevel(string text, params char[] delimiters)
    {
        var parts = new List<string>();
        var start = 0;
        var parentheses = 0;
        var brackets = 0;
        var constraints = 0;

        for (var i = 0; i < text.Length; i++)
        {
            switch (text[i])
            {
                case '(':
                    parentheses++;
                    break;
                case ')':
                    parentheses--;
                    break;
                case '[':
                    brackets++;
                    break;
                case ']':
                    brackets--;
                    break;
                case '<':
                    constraints++;
                    break;
                case '>':
                    if (constraints > 0)
                        constraints--;
                    break;
            }

            if (delimiters.Contains(text[i]) && parentheses == 0 && brackets == 0 && constraints == 0)
            {
                parts.Add(text[start..i].Trim());
                start = i + 1;
            }
        }

        parts.Add(text[start..].Trim());
        return parts;
    }
}
